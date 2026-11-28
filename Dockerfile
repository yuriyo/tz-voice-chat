FROM node:20-bullseye AS builder

WORKDIR /workspace
COPY package.json package-lock.json* ./
RUN npm install
COPY . ./
# Build the in-repo library and use it instead of the npm-registry copy.
RUN cd packages/tz-voice-chat && ../../node_modules/.bin/vite build
RUN rm -rf node_modules/tz-voice-chat && ln -s ../packages/tz-voice-chat node_modules/tz-voice-chat
RUN node scripts/copy-vendor.mjs
RUN npm run build

FROM node:20-bullseye AS runner
WORKDIR /workspace
COPY package.json package-lock.json* ./
RUN npm install --production
COPY --from=builder /workspace/dist ./dist
COPY --from=builder /workspace/server ./server
COPY --from=builder /workspace/.env.example ./

EXPOSE 3000
ENV NODE_ENV=production
CMD ["node", "server/index.js"]
