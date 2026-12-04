# One container runs the Node API and the Python analysis engine together (used by Render).
FROM node:20-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip python3-venv && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY intelligence-service/requirements.txt intelligence-service/requirements.txt
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r intelligence-service/requirements.txt
COPY package*.json ./
COPY scripts/vendor.js scripts/vendor.js
RUN npm ci --omit=dev --ignore-scripts
COPY . .
ENV NODE_ENV=production INTELLIGENCE_SPAWN=true INTELLIGENCE_URL=http://127.0.0.1:8001 PYTHON=/opt/venv/bin/python PORT=10000
EXPOSE 10000
CMD ["node", "server/index.js"]
