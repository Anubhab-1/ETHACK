FROM node:22-slim

WORKDIR /frontend

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .

ARG AETHER_BACKEND_URL=http://backend:8000
ENV AETHER_BACKEND_URL=${AETHER_BACKEND_URL}
ENV NEXT_PUBLIC_API_URL=""
ENV PORT=3000
ENV NODE_OPTIONS="--max-old-space-size=4096"

RUN npm run build \
    && useradd --create-home --shell /bin/bash nextjs \
    && chown -R nextjs:nextjs /frontend

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "run", "start"]
