# Imagem do CRM para rodar em servidor próprio (VPS), com Docker.
#
# Na Railway esta imagem NÃO é usada: o railway.json fixa o builder RAILPACK.
# Ela existe para a hospedagem na Hostinger (ver infra/hostinger/README.md).
#
# Três estágios: instala as dependências, compila, e monta a imagem final só com
# o que precisa para rodar. O estágio de compilação é o que consome memória
# (o `next build` chega perto de 1,5 GB); o limite abaixo vale SÓ para ele.

FROM node:22-bookworm-slim AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
# Todas as dependências, inclusive as de desenvolvimento: o Prisma (migrations)
# e o tsx (scripts como usuario:criar) precisam estar na imagem final.
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS compilacao
WORKDIR /app
ARG MEMORIA_DA_COMPILACAO=1536
ENV NODE_OPTIONS=--max-old-space-size=${MEMORIA_DA_COMPILACAO} \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=dependencias /app/node_modules ./node_modules
COPY . .
# `npm run build` roda copiar-pdfjs (prebuild), `prisma generate` e `next build`.
# Nenhum deles conecta no banco: o cliente do Prisma só abre conexão no primeiro uso.
RUN npm run build

FROM node:22-bookworm-slim AS execucao
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*
# O app inteiro: .next, node_modules, lib/generated (cliente do Prisma), public.
COPY --from=compilacao --chown=node:node /app ./
USER node
EXPOSE 3000
# O limite de 256 MB do heap está no script "start" do package.json
# (como na Railway: nunca em NODE_OPTIONS, que afetaria também o build).
CMD ["npm", "run", "start"]
