# syntax=docker/dockerfile:1

# The collector is a single static binary, so the runtime image is scratch.
FROM golang:1.26 AS build
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/collector .

FROM scratch
# Runs as root on purpose: Caddy writes the log volume root-owned, mode 600, so
# nothing else can read it. The container itself is the sandbox — read-only,
# no network, all capabilities dropped (see edge/stacks/analytics).
COPY --from=build /out/collector /collector
ENTRYPOINT ["/collector"]
