# Purchase approval suite

This monorepo contains three standalone projects. Each keeps its own dependencies and build commands:

- `api/` — ASP.NET Core API, currently targeting .NET 10 and SQL Server.
- `frontend-vue/` — Vue application.
- `frontend-angular/` — Angular application.

The local development settings, database files, build output, and installed dependencies are intentionally excluded from Git. Configure the API connection string in the environment before starting it:

```powershell
$env:ConnectionStrings__PurchaseDatabase = "<SQL Server connection string>"
Set-Location api
dotnet run --urls http://localhost:5170
```

In separate terminals, start either frontend:

```powershell
Set-Location frontend-vue
npm.cmd install
npm.cmd run dev
```

```powershell
Set-Location frontend-angular
npm.cmd install
npm.cmd start
```

Both frontends proxy `/api` to the API at `http://localhost:5170`.
