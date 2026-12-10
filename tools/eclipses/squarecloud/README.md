# AFFiNE EclipSes na Square Cloud

Arquivos do app "AFFiNE teste" (`eclipse-affine.squareweb.app`), que roda sem Docker como app Node.
São cópias do que está na raiz do app na Square: quem mudar um deles lá muda aqui também.

| Arquivo | Para que serve |
|---|---|
| `start.mjs` | Partida: restaura o `node_modules`, abre as pontes locais do Postgres (certificado de cliente) e do Redis (só banco 0), roda as migrations e sobe o servidor. |
| `squarecloud.app` | Configuração do app na Square (memória, subdomínio, comando de início). |
| `package.json` / `package-lock.json` | Sem dependências, de propósito. |
| `pull.py` | Lê a imagem oficial `ghcr.io/toeverything/affine:0.27.4` e baixa a camada da pasta `/app`. |
| `build.py` | Monta os zips em partes de até 100 MB a partir de `app-layer.tar.gz`. |

## Variáveis de ambiente (os valores ficam só na Square)

`AFFINE_DB_URL`, `AFFINE_DB_PEM_B64`, `AFFINE_REDIS_URL`, `AFFINE_PRIVATE_KEY_B64`, `AFFINE_PUBLIC_HOST`.

## O node_modules some a cada restart

A Square roda `npm install` em todo restart. Como o `package.json` não tem dependências, o npm apaga o
`node_modules` que veio da imagem oficial. Sem ele o `start.mjs` não acha o Prisma e o site fica em
"Instalação em andamento" (503). Isso aconteceu em 09/12/2026.

Por isso há uma cópia em `deps/node_modules` (fora do alcance do npm). O `start.mjs` copia essa pasta de
volta quando falta `node_modules/prisma/build/index.js`, em uns 4 segundos. Não apague `deps/`.

## Publicar

- Site: artefato `web` do workflow `eclipses-web.yml`, zipado em `static/` sem `.map`.
- Servidor: artefato `server-dist` do workflow `eclipses-server.yml`, em `dist/`.
- `squarecloud app commit <app> --file <zip> --restart`.
- Depois de todo restart, acompanhe `squarecloud app logs <app>` até aparecer `[start] subindo o servidor`.
  Não basta ver o arquivo novo no ar: com o servidor parado, a Square responde 503 com "Instalação em andamento".

## Montar do zero

1. `python pull.py` mostra as camadas da imagem. `python pull.py <digest>` baixa a camada com a pasta `app/`
   para `app-layer.tar.gz`.
2. `python build.py` (nesta pasta) gera `p1-base` (estes arquivos), `p2-node_modules` (em `deps/`),
   `p3-server`, `p4-static-a` e `p5-static-b`. `static/mobile` também é obrigatório.
3. Envie cada zip com `squarecloud app commit`, crie as variáveis e reinicie. O Postgres precisa de um
   database próprio (não o `postgres` padrão) para a extensão `vector`.
4. Por cima, publique os artefatos `web` e `server-dist` do fork.
