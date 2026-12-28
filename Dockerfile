FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json tsconfig.app.json tsconfig.node.json tailwind.config.js postcss.config.js vite.config.ts vitest.config.ts ./
COPY src ./src

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine

ENV NGINX_ENVSUBST_FILTER="^(PORT|BACKEND_URL|BACKEND_HOST)$"

USER root
RUN install -d -m 0755 /etc/nginx/templates /etc/nginx/snippets
COPY --from=builder --chmod=0755 /app/dist /usr/share/nginx/html
COPY --chmod=0644 nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=0644 nginx/security-headers.conf /etc/nginx/snippets/fractanomics-security-headers.conf
COPY --chmod=0755 nginx/15-fractanomics.envsh /docker-entrypoint.d/15-fractanomics.envsh
USER 101

EXPOSE 8080
