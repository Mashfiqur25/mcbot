FROM node:22-alpine

# Install dependencies needed for native modules
RUN apk add --no-cache python3 make g++

# Create app directory
WORKDIR /app

# Copy package files first (for better layer caching)
COPY package*.json ./

# Install Node.js dependencies
RUN npm install --omit=dev

# Copy application source
COPY . .

# Expose the app port
EXPOSE 3000

# Start the application
CMD ["node", "server.js"]