//! Async off-main-thread native `PdfPageProvider` backed by `HayroPdfRenderer`:
//! - Parses each distinct `(cache_key, len, content_hash)` PDF at most once (`<= 4` docs LRU)
//!   and extracts all page `(width_pt, height_pt)` dimensions up front without rasterization.
//! - Retains ZERO permanent pixel caches in the provider; background worker completions live
//!   only in a bounded (`<= 32 MiB`) take-on-read staging mailbox until `PlaygroundView` moves
//!   them into its single authoritative `<= 96 MiB` viewer cache (or drops them via `drop_image`).

use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{Arc, Condvar, Mutex, OnceLock},
};

use blocksuite_preview::pdf::{HayroPdfRenderer, PdfPageRenderer, PdfRenderRequest};

use super::{
    PdfAsyncPageResult, PdfPageCount, PdfPageProvider, PdfPreviewPage,
    code_preview::notify_preview_wakeup,
    pdf_preview::fast_pdf_content_hash,
    preview::{bump_preview_revision, rgba_buffer_to_render_image},
};

const MAX_PARSED_PDF_DOCS: usize = 4;
const PDF_WORKER_THREADS: usize = 2;
const MAX_QUEUED_PDF_JOBS: usize = 24;
const MAX_STAGED_PDF_BYTES: usize = 32 * 1024 * 1024;

type PdfDocKey = (String, usize, u64);
type PdfJobKey = (PdfDocKey, usize, u32);

#[derive(Clone)]
struct ParsedPdfEntry {
    renderer: Arc<Mutex<HayroPdfRenderer>>,
    dims: Arc<Vec<(f32, f32)>>,
}

#[derive(Default)]
struct ParsedDocCache {
    map: HashMap<PdfDocKey, ParsedPdfEntry>,
    invalid: HashSet<PdfDocKey>,
    order: VecDeque<PdfDocKey>,
}

impl ParsedDocCache {
    fn get(&mut self, key: &PdfDocKey) -> Option<Result<ParsedPdfEntry, ()>> {
        if self.invalid.contains(key) {
            return Some(Err(()));
        }
        let entry = self.map.get(key)?.clone();
        if self.order.back() != Some(key) {
            self.order.retain(|k| k != key);
            self.order.push_back(key.clone());
        }
        Some(Ok(entry))
    }

    fn insert_valid(&mut self, key: PdfDocKey, entry: ParsedPdfEntry) {
        if !self.map.contains_key(&key) {
            while self.map.len() >= MAX_PARSED_PDF_DOCS {
                let Some(oldest) = self.order.pop_front() else {
                    break;
                };
                self.map.remove(&oldest);
            }
            self.order.push_back(key.clone());
        }
        self.map.insert(key, entry);
    }

    fn insert_invalid(&mut self, key: PdfDocKey) {
        if self.invalid.len() >= 64 {
            self.invalid.clear();
        }
        self.invalid.insert(key);
    }
}

#[derive(Default)]
struct PdfStagingMailbox {
    ready: HashMap<PdfJobKey, (PdfPreviewPage, usize)>,
    order: VecDeque<PdfJobKey>,
    failed: HashSet<PdfJobKey>,
    total_bytes: usize,
}

impl PdfStagingMailbox {
    fn take(&mut self, key: &PdfJobKey) -> Option<Result<PdfPreviewPage, ()>> {
        if let Some((page, bytes)) = self.ready.remove(key) {
            self.total_bytes = self.total_bytes.saturating_sub(bytes);
            self.order.retain(|k| k != key);
            return Some(Ok(page));
        }
        if self.failed.remove(key) {
            return Some(Err(()));
        }
        None
    }

    fn stage_ready(&mut self, key: PdfJobKey, page: PdfPreviewPage, bytes: usize) {
        self.failed.remove(&key);
        if let Some((_, old_bytes)) = self.ready.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(old_bytes);
            self.order.retain(|k| k != &key);
        }
        while !self.order.is_empty()
            && self.total_bytes.saturating_add(bytes) > MAX_STAGED_PDF_BYTES
        {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            if let Some((_, b)) = self.ready.remove(&oldest) {
                self.total_bytes = self.total_bytes.saturating_sub(b);
            }
        }
        self.total_bytes = self.total_bytes.saturating_add(bytes);
        self.order.push_back(key.clone());
        self.ready.insert(key, (page, bytes));
    }

    fn stage_failed(&mut self, key: PdfJobKey) {
        if self.failed.len() >= 128 {
            self.failed.clear();
        }
        self.failed.insert(key);
    }
}

struct PdfRenderJob {
    key: PdfJobKey,
    renderer: Arc<Mutex<HayroPdfRenderer>>,
    page_count: usize,
    scale: f32,
}

#[derive(Default)]
struct PdfWorkerQueue {
    jobs: VecDeque<PdfRenderJob>,
    in_flight: HashSet<PdfJobKey>,
    active_workers: usize,
}

struct NativePdfRuntime {
    docs: Mutex<ParsedDocCache>,
    mailbox: Mutex<PdfStagingMailbox>,
    queue: Mutex<PdfWorkerQueue>,
    cv_work: Condvar,
    cv_idle: Condvar,
}

fn pdf_runtime() -> &'static Arc<NativePdfRuntime> {
    static RT: OnceLock<Arc<NativePdfRuntime>> = OnceLock::new();
    RT.get_or_init(|| {
        let rt = Arc::new(NativePdfRuntime {
            docs: Mutex::new(ParsedDocCache::default()),
            mailbox: Mutex::new(PdfStagingMailbox::default()),
            queue: Mutex::new(PdfWorkerQueue::default()),
            cv_work: Condvar::new(),
            cv_idle: Condvar::new(),
        });
        for idx in 0..PDF_WORKER_THREADS {
            let worker_rt = Arc::clone(&rt);
            let _ = std::thread::Builder::new()
                .name(format!("affine-pdf-preview-{idx}"))
                .spawn(move || pdf_worker_loop(worker_rt));
        }
        rt
    })
}

fn doc_key_for(cache_key: &str, bytes: &[u8]) -> PdfDocKey {
    (
        cache_key.to_string(),
        bytes.len(),
        fast_pdf_content_hash(bytes),
    )
}

fn resolve_parsed_doc(cache_key: &str, bytes: &[u8]) -> Result<ParsedPdfEntry, ()> {
    let key = doc_key_for(cache_key, bytes);
    let rt = pdf_runtime();
    if let Some(hit) = rt.docs.lock().unwrap_or_else(|p| p.into_inner()).get(&key) {
        return hit;
    }
    let parsed = match HayroPdfRenderer::from_bytes(bytes.to_vec()) {
        Ok(doc) if doc.page_count() > 0 => {
            let count = doc.page_count();
            let mut dims = Vec::with_capacity(count);
            for i in 0..count {
                let sz = doc
                    .page_size(i)
                    .map(|s| (s.width_pt.max(1.0), s.height_pt.max(1.0)))
                    .unwrap_or((595.0, 842.0));
                dims.push(sz);
            }
            Ok(ParsedPdfEntry {
                renderer: Arc::new(Mutex::new(doc)),
                dims: Arc::new(dims),
            })
        }
        _ => Err(()),
    };
    let mut docs = rt.docs.lock().unwrap_or_else(|p| p.into_inner());
    match &parsed {
        Ok(entry) => docs.insert_valid(key, entry.clone()),
        Err(()) => docs.insert_invalid(key),
    }
    parsed
}

fn render_with_entry(
    entry: &ParsedPdfEntry,
    page_index: usize,
    scale: f32,
) -> Option<(PdfPreviewPage, usize)> {
    let page_count = entry.dims.len();
    if page_index >= page_count {
        return None;
    }
    let buf = {
        let guard = entry.renderer.lock().unwrap_or_else(|p| p.into_inner());
        guard
            .render_page(PdfRenderRequest::for_page(page_index, scale))
            .ok()?
    };
    let bytes = buf.byte_len();
    let image = rgba_buffer_to_render_image(&buf)?;
    Some((
        PdfPreviewPage {
            page_index,
            page_count,
            image,
            width_pt: buf.logical_width.max(1.0),
            height_pt: buf.logical_height.max(1.0),
        },
        bytes,
    ))
}

fn pdf_worker_loop(rt: Arc<NativePdfRuntime>) {
    loop {
        let job = {
            let mut q = rt.queue.lock().unwrap_or_else(|p| p.into_inner());
            while q.jobs.is_empty() {
                q = rt.cv_work.wait(q).unwrap_or_else(|p| p.into_inner());
            }
            let job = q.jobs.pop_front().unwrap();
            q.active_workers += 1;
            job
        };

        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let buf = {
                let guard = job.renderer.lock().unwrap_or_else(|p| p.into_inner());
                guard
                    .render_page(PdfRenderRequest::for_page(job.key.1, job.scale))
                    .ok()
            }?;
            let bytes = buf.byte_len();
            let image = rgba_buffer_to_render_image(&buf)?;
            Some((
                PdfPreviewPage {
                    page_index: job.key.1,
                    page_count: job.page_count,
                    image,
                    width_pt: buf.logical_width.max(1.0),
                    height_pt: buf.logical_height.max(1.0),
                },
                bytes,
            ))
        }))
        .ok()
        .flatten();

        {
            let mut mb = rt.mailbox.lock().unwrap_or_else(|p| p.into_inner());
            match outcome {
                Some((page, bytes)) => mb.stage_ready(job.key.clone(), page, bytes),
                None => mb.stage_failed(job.key.clone()),
            }
        }
        bump_preview_revision();

        {
            let mut q = rt.queue.lock().unwrap_or_else(|p| p.into_inner());
            q.in_flight.remove(&job.key);
        }
        notify_preview_wakeup();
        {
            let mut q = rt.queue.lock().unwrap_or_else(|p| p.into_inner());
            q.active_workers = q.active_workers.saturating_sub(1);
            if q.jobs.is_empty() && q.active_workers == 0 {
                rt.cv_idle.notify_all();
            }
        }
    }
}

pub(super) struct NativePdfPageProvider;

impl PdfPageProvider for NativePdfPageProvider {
    fn page_count(&self, cache_key: &str, bytes: &[u8]) -> PdfPageCount {
        match resolve_parsed_doc(cache_key, bytes) {
            Ok(entry) => PdfPageCount::Ready(entry.dims.len()),
            Err(()) => PdfPageCount::Invalid,
        }
    }

    fn page_dimensions(&self, cache_key: &str, bytes: &[u8]) -> Option<Vec<(f32, f32)>> {
        let entry = resolve_parsed_doc(cache_key, bytes).ok()?;
        Some((*entry.dims).clone())
    }

    fn render_pdf_page(
        &self,
        cache_key: &str,
        bytes: &[u8],
        page_index: usize,
        scale: f32,
    ) -> Option<PdfPreviewPage> {
        let entry = resolve_parsed_doc(cache_key, bytes).ok()?;
        render_with_entry(&entry, page_index, scale).map(|(page, _)| page)
    }

    fn request_pdf_page_async(
        &self,
        cache_key: &str,
        bytes: &[u8],
        page_index: usize,
        scale: f32,
    ) -> PdfAsyncPageResult {
        let doc_key = doc_key_for(cache_key, bytes);
        let scale_bits = scale.to_bits();
        let job_key: PdfJobKey = (doc_key.clone(), page_index, scale_bits);
        let rt = pdf_runtime();
        if let Some(staged) = rt
            .mailbox
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take(&job_key)
        {
            return match staged {
                Ok(page) => PdfAsyncPageResult::Ready(page),
                Err(()) => PdfAsyncPageResult::Failed,
            };
        }

        let Ok(entry) = resolve_parsed_doc(cache_key, bytes) else {
            return PdfAsyncPageResult::Failed;
        };
        let page_count = entry.dims.len();
        if page_index >= page_count {
            return PdfAsyncPageResult::Failed;
        }

        let mut q = rt.queue.lock().unwrap_or_else(|p| p.into_inner());
        if !q.in_flight.contains(&job_key) {
            // Supersede any unstarted main-page job for the same `(doc_key, page_index)` at an
            // older zoom tier (keep low-res `0.35` thumbnail jobs intact).
            let thumb_bits = 0.35_f32.to_bits();
            if scale_bits != thumb_bits {
                let PdfWorkerQueue {
                    jobs, in_flight, ..
                } = &mut *q;
                jobs.retain(|existing| {
                    let supersede = existing.key.0 == doc_key
                        && existing.key.1 == page_index
                        && existing.key.2 != thumb_bits
                        && existing.key.2 != scale_bits;
                    if supersede {
                        in_flight.remove(&existing.key);
                    }
                    !supersede
                });
            }
            while q.jobs.len() >= MAX_QUEUED_PDF_JOBS {
                let Some(dropped) = q.jobs.pop_front() else {
                    break;
                };
                q.in_flight.remove(&dropped.key);
            }
            q.in_flight.insert(job_key.clone());
            q.jobs.push_back(PdfRenderJob {
                key: job_key,
                renderer: Arc::clone(&entry.renderer),
                page_count,
                scale,
            });
            rt.cv_work.notify_one();
        }
        PdfAsyncPageResult::Pending
    }
}

/// Deterministically blocks until all enqueued native background PDF preview jobs complete.
/// Intended for headless offscreen screenshot harnesses and `TestSession::settle` (zero `sleep`).
pub fn flush_native_pdf_previews() {
    let rt = pdf_runtime();
    let mut q = rt.queue.lock().unwrap_or_else(|p| p.into_inner());
    while !q.jobs.is_empty() || q.active_workers > 0 {
        q = rt.cv_idle.wait(q).unwrap_or_else(|p| p.into_inner());
    }
}

/// Drains any unconsumed staged background PDF renders, returning their `RenderImage` handles
/// so `PlaygroundView` can queue them for deferred `window.drop_image` reclamation.
pub fn clear_staged_native_pdf_previews() -> Vec<Arc<ui::RenderImage>> {
    let rt = pdf_runtime();
    let mut mb = rt.mailbox.lock().unwrap_or_else(|p| p.into_inner());
    mb.order.clear();
    mb.failed.clear();
    mb.total_bytes = 0;
    mb.ready.drain().map(|(_, (page, _))| page.image).collect()
}

/// Total RGBA bytes currently waiting in the native staging mailbox (`0` once consumed).
pub fn native_pdf_staged_bytes() -> usize {
    pdf_runtime()
        .mailbox
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .total_bytes
}

/// Returns `true` when no native background PDF rasterization jobs are queued or running.
pub fn native_pdf_is_idle() -> bool {
    let q = pdf_runtime()
        .queue
        .lock()
        .unwrap_or_else(|p| p.into_inner());
    q.jobs.is_empty() && q.active_workers == 0
}
