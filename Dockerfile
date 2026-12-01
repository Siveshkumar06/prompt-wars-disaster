FROM node:22-alpine AS base

WORKDIR /app

# Install dependencies cleanly
COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund

# Copy application source
COPY . .

# Build frontend Vite bundle
RUN npm run build

# Create writable runtime directories for non-root execution
RUN mkdir -p /app/data /app/uploads && chown -R node:node /app/data /app/uploads

USER node

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npm", "run", "start"]
