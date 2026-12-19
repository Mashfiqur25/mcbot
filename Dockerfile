# Stage 1: Build dependencies
FROM node:22-alpine AS builder

# Install build dependencies for native Node.js modules
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Copy package configuration
COPY package*.json ./

# Install dependencies
RUN npm install

# Stage 2: Production runner
FROM node:22-alpine AS runner

WORKDIR /app

# Copy package configurations and node_modules from builder stage
COPY --chown=node:node package*.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules

# Clean up devDependencies if any were installed
RUN npm prune --omit=dev

# Copy application source code with proper non-privileged user permissions
COPY --chown=node:node . .

# Create a writable mount point for the SQLite database volume
RUN mkdir -p /app/data && chown node:node /app/data

# Expose the application port
EXPOSE 3000

# Run container under the non-privileged node user for security
USER node

# Start the application
CMD ["node", "server.js"]