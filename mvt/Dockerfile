# Build stage: better-sqlite3 is a native module. If no prebuilt binary
# can be downloaded it compiles from source, which needs python3, make and g++.
FROM node:22-slim AS deps
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Runtime stage: no compiler, just the installed modules and the app.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Demo site and runner, so the same image can serve the demo:
#   docker run -e LIFTLAB_ADMIN_PASSWORD=… -e LIFTLAB_PUBLIC_URL=https://… IMAGE node run-demo.js --host 0.0.0.0 --no-browser --reset
COPY demo ./demo
COPY run-demo.js ./
EXPOSE 8000
CMD ["node", "src/server.js"]
