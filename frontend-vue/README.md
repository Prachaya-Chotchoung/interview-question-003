# IT 03 Purchase Document Approval

The Vue frontend reads and updates purchase documents through the .NET API in
`C:\@Source\api.net.example.com`. Start both applications in separate terminals.

Start the API:

```powershell
Set-Location C:\@Source\api.net.example.com
dotnet run --launch-profile http
```

Start the frontend:

```powershell
Set-Location C:\@Source\web.vue.example.com
npm install
npm run dev
```

Vite proxies `/api` requests to `http://localhost:5170`. The frontend uses
`GET /api/purchase-documents` to load documents, `POST` to the same route
to create a purchase request with an API-generated `IT03-YYYYMM-###` document
number (sequence resets each month), and posts decisions to `/{id}/approve` or
`/{id}/reject` with a required `reason`.
