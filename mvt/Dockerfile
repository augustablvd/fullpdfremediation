FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Demo site and runner, so the same image can serve the demo:
#   docker run -e LIFTLAB_ADMIN_PASSWORD=… -e LIFTLAB_PUBLIC_URL=https://… IMAGE node run-demo.js --host 0.0.0.0 --no-browser --reset
COPY demo ./demo
COPY run-demo.js ./
EXPOSE 8000
CMD ["node", "src/server.js"]
