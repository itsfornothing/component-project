# Stage 1: Build dependencies
FROM node:20-alpine AS builder

WORKDIR /build

# Copy root package files and libs
COPY package.json package-lock.json ./
COPY libs/ ./libs/

# Copy service package.json
COPY services/geo-service/package.json ./services/geo-service/

# Install dependencies for this service only
RUN npm ci -w services/geo-service --include-workspace-root

# Copy service source code and API documentation
COPY services/geo-service/src ./services/geo-service/src
COPY services/geo-service/openapi.yaml ./services/geo-service/openapi.yaml

# Stage 2: Production image
FROM node:20-alpine

WORKDIR /app

# Copy node_modules and source from builder
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/libs ./libs
COPY --from=builder /build/services/geo-service ./

# Switch to non-root user
USER node

# Expose port
EXPOSE 3003

# Health check
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3003/health || exit 1

# Start the service
CMD ["node", "src/server.js"]
