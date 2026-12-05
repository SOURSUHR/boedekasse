# Bødekassen – samlet image: PocketBase + bygget SvelteKit-frontend.
# Virker på både amd64 og arm64 (PocketBase bygges fra kildekode med push-udvidelsen).

# --- 1) Byg SvelteKit-frontenden ---------------------------------------------
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- 2) Byg PocketBase (med Web Push, se pocketbase/server) ------------------
FROM golang:1-alpine AS pb
ENV CGO_ENABLED=0 GOTOOLCHAIN=auto
WORKDIR /src
COPY pocketbase/server/go.mod pocketbase/server/go.sum ./
RUN go mod download
COPY pocketbase/server/*.go ./
RUN go build -trimpath -tags timetzdata -ldflags="-s -w" -o /out/pocketbase .

# --- 3) Runtime --------------------------------------------------------------
FROM alpine:3.20
ENV TZ=Europe/Copenhagen
WORKDIR /pb
COPY --from=pb /out/pocketbase /pb/pocketbase
COPY pocketbase/pb_migrations /pb/pb_migrations
COPY pocketbase/pb_hooks /pb/pb_hooks
COPY --from=web /web/build /pb/pb_public

EXPOSE 8080
VOLUME /pb/pb_data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["/pb/pocketbase", "serve", "--http=0.0.0.0:8080", \
     "--dir=/pb/pb_data", "--publicDir=/pb/pb_public", \
     "--hooksDir=/pb/pb_hooks", "--migrationsDir=/pb/pb_migrations"]
