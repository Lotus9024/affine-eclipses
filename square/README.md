# AFFiNE EclipSes na Square Cloud

Arquivos usados para rodar o AFFiNE na Square Cloud sem Docker.

- `start.mjs`: script de partida. Abre duas pontes locais (Postgres com certificado de cliente, Redis com um único banco), roda as migrations e sobe o servidor.
- `squarecloud.app`: configuração do aplicativo na Square.
- `package.json`: versão sem dependências, para a Square não rodar `npm install`.
- `config.json`: configuração do AFFiNE (vazia por enquanto).
- `pull.py` e `build.py`: baixam a camada `/app` da imagem oficial e montam os zips em partes de até 100 MB.

Variáveis de ambiente do aplicativo (valores ficam só na Square):
`AFFINE_DB_URL`, `AFFINE_DB_PEM_B64`, `AFFINE_REDIS_URL`, `AFFINE_PRIVATE_KEY_B64`, `AFFINE_PUBLIC_HOST`.

O Postgres precisa de um database próprio (não o `postgres` padrão) para ativar a extensão `vector`.
