FROM golang:1.27.5-alpine3.24 AS build
WORKDIR /src
ENV GOTOOLCHAIN=local CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
RUN go build -trimpath -ldflags="-s -w" -o /out/learn ./cmd/learn

FROM alpine:3.25.1
COPY --from=build /out/learn /usr/local/bin/learn
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/learn"]
