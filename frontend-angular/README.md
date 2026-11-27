# Purchase approval dashboard (Angular)

This is a standalone Angular application that mirrors the Vue purchase-approval workflow. It has its own source, styles, and dependencies; it does not import or depend on the Vue project.

## Run locally

The .NET API should be running at `http://localhost:5170`. The Angular development server proxies `/api` requests to it using `proxy.conf.json`.

```bash
npm install
npm start
```

Open `http://localhost:4200`.

## Build and test

```bash
npm run build
npm test -- --watch=false
```
