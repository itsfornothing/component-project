# Stage 1: Build dependencies
FROM node:20-alpine AS builder

WORKDIR /build

# Copy root package files and libs
COPY package.json package-lock.json ./
COPY libs/ ./libs/

# Copy service package.json
COPY services/auth-service/package.json ./services/auth-service/

# Install dependencies for this service only
RUN npm ci -w services/auth-service --include-workspace-root

# Copy service source code and API documentation
COPY services/auth-service/src ./services/auth-service/src
COPY services/auth-service/openapi.yaml ./services/auth-service/openapi.yaml

# Stage 2: Production image
FROM node:20-alpine

WORKDIR /app

# Copy node_modules and source from builder
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/libs ./libs
COPY --from=builder /build/services/auth-service ./

# Create keys directory and set ownership
RUN mkdir -p /app/keys && chown -R node:node /app/keys

# Switch to node user
USER node

# Expose port
EXPOSE 3001

# Health check
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/health || exit 1

# Start the service
CMD ["node", "src/server.js"]
