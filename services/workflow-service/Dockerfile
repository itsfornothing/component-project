# Stage 1: Build dependencies
FROM node:20-alpine AS builder

WORKDIR /build

# Copy root package files and libs
COPY package.json package-lock.json ./
COPY libs/ ./libs/

# Copy service package.json
COPY services/workflow-service/package.json ./services/workflow-service/

# Install dependencies for this service only
RUN npm ci -w services/workflow-service --include-workspace-root

# Copy service source code and API documentation
COPY services/workflow-service/src ./services/workflow-service/src
COPY services/workflow-service/openapi.yaml ./services/workflow-service/openapi.yaml

# Stage 2: Production image
FROM node:20-alpine

WORKDIR /app

# Copy node_modules and source from builder
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/libs ./libs
COPY --from=builder /build/services/workflow-service ./

# Switch to non-root user
USER node

# Expose port
EXPOSE 3004

# Health check
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3004/health || exit 1

# Start the service
CMD ["node", "src/server.js"]
