# Build from the repository root: docker build -f infra/admin.Dockerfile --build-arg VITE_API_URL=https://api.example.com .
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
RUN npm ci -w @glocal-health/admin -w @glocal-health/shared --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/admin apps/admin
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" && npm run build -w @glocal-health/admin

FROM nginxinc/nginx-unprivileged:1.29-alpine
ARG VITE_API_URL
ENV API_ORIGIN=$VITE_API_URL
COPY infra/admin.nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 8080
