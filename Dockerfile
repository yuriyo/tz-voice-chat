FROM node:20-bullseye AS builder

WORKDIR /workspace
# tz-voice-chat is a local "file:" dependency (symlinked); its package.json must exist at install time.
COPY package.json package-lock.json* ./
COPY packages/tz-voice-chat/package.json ./packages/tz-voice-chat/package.json
RUN npm install
COPY . ./
# Build the in-repo library (client bundle -> packages/tz-voice-chat/dist).
RUN cd packages/tz-voice-chat && ../../node_modules/.bin/vite build
RUN node scripts/copy-vendor.mjs
RUN npm run build

FROM node:20-bullseye AS runner
WORKDIR /workspace
COPY package.json package-lock.json* ./
COPY packages/tz-voice-chat/package.json ./packages/tz-voice-chat/package.json
RUN npm install --production
COPY --from=builder /workspace/dist ./dist
COPY --from=builder /workspace/server ./server
# The server half of the library (tz-voice-chat/server + shared schema) is plain ESM, shipped as source.
COPY --from=builder /workspace/packages/tz-voice-chat/server ./packages/tz-voice-chat/server
COPY --from=builder /workspace/packages/tz-voice-chat/shared ./packages/tz-voice-chat/shared
COPY --from=builder /workspace/.env.example ./

EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "server/index.js"]
