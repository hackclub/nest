FROM docker.io/oven/bun:1.3 AS build

WORKDIR /app
COPY . .

RUN bun install --frozen-lockfile

WORKDIR /app/backend

RUN bun run build:server

WORKDIR /app/frontend

RUN bun run build

FROM docker.io/oven/bun:1.3-alpine AS base

EXPOSE 3000

FROM golang:1.25-alpine AS cli-build
WORKDIR /cli
COPY --from=cli-src . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -o /nest .

FROM base as backend
ENV NEST_CLI_PATH=/app/nest

EXPOSE 3001

COPY --from=build /app/backend/dist /app
COPY --from=cli-build /nest /app/nest

WORKDIR /app

CMD ["run", "--sql-preconnect", "./index.js"]

FROM docker.io/oven/bun:1.3-alpine as migrate

WORKDIR /app

COPY --from=build /app /app
WORKDIR /app/backend

CMD ["run","db:migrate"]

FROM base as frontend

COPY --from=build /app/frontend/build /app

WORKDIR /app

CMD ["run","./index.js"]
