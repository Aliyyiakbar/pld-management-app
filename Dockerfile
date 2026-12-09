# All-in-one PLD image: client build + API server in a single container.
# One Render/Railway/Fly service serves the entire app — no separate static host.
#
#   docker build -t pld .
#   docker run -p 5000:5000 --env-file server/.env pld
#
# Or zero-config demo:  docker run -p 5000:5000 -e PLD_DEMO_MODE=1 pld

# ---- Stage 1: build the client ----
FROM node:20-alpine AS client-build
WORKDIR /build/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
# Empty VITE_API_URL = same-origin relative /api calls, which is how the
# all-in-one server serves the API.
RUN npm run build

# ---- Stage 2: server runtime ----
FROM node:20-alpine

# Compilers/interpreters for the student-code sandbox
RUN apk update && apk add --no-cache \
    python3 \
    gcc \
    g++ \
    make \
    openjdk17 \
    curl \
    bash \
    dotnet8-sdk

WORKDIR /usr/src/app

COPY server/package*.json ./
RUN npm ci --omit=dev

COPY server/ ./

# Client build lands where the server looks for it (../client/dist)
RUN mkdir -p /usr/src/client
COPY --from=client-build /build/client/dist /usr/src/client/dist

# Unprivileged user: the sandbox executes student-supplied code.
RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /home/app \
    && chown -R app:app /home/app /usr/src/app /usr/src/client

USER app
ENV HOME=/home/app
ENV PATH="${PATH}:/home/app/.dotnet/tools"
ENV NODE_ENV=production

RUN dotnet tool install -g dotnet-script

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://localhost:5000/api/health || exit 1

CMD ["node", "index.js"]
