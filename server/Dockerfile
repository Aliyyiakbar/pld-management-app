FROM node:20-alpine

# Install compilers for hybrid execution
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

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .

# Run as an unprivileged user: the sandbox executes student-supplied code,
# so root in the container would turn any scanner bypass into full
# container compromise.
RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /home/app \
    && chown -R app:app /home/app /usr/src/app

USER app
ENV HOME=/home/app
ENV PATH="${PATH}:/home/app/.dotnet/tools"

# Install dotnet-script for C# support (per-user, since we run unprivileged)
RUN dotnet tool install -g dotnet-script

EXPOSE 5000

# Container healthcheck: orchestrators (Render, Docker Compose) restart
# the container if the process hangs without crashing.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://localhost:5000/api/health || exit 1

CMD ["npm", "start"]
