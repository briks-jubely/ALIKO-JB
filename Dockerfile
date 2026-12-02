# Build stage
FROM node:24-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

RUN npm run build

# Production stage
FROM node:24-slim AS runtime

WORKDIR /app

RUN npm install -g serve

COPY --from=0 /app/dist ./dist
EXPOSE 8080

CMD ["serve", "-s", "dist", "-l", "8080"]
