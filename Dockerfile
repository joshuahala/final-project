# One image: the Express server serves the API under /api and the built React app.

# 1) Build the React app
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# 2) Build the TypeScript server
FROM node:22-alpine AS server-build
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# 3) Runtime image
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY --from=server-build /app/server/dist ./dist
# The server looks for ../../client/dist relative to dist/, which is /app/client/dist
COPY --from=client-build /app/client/dist /app/client/dist

ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "dist/index.js"]
