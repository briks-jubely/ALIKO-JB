FROM node:24-slim AS frontend
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim AS runtime
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev
COPY backend ./backend
COPY --from=frontend /app/dist ./dist
ENV NODE_ENV=production
EXPOSE 8081
CMD ["node", "backend/server.js"]
