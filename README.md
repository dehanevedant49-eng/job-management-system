# Juno Job Management System

A responsive PHP/MySQL job and team management application with administrator, manager, and employee workspaces.

## Requirements

- PHP 8.1 or newer with `pdo_mysql` and `fileinfo` enabled
- MySQL 8.0 or newer
- A web server configured to execute PHP

## Install

1. Create the database and tables by importing `schema.sql` in MySQL Workbench or phpMyAdmin. The script creates the `job_management` database, related tables, job categories, and default settings.
2. Configure the database connection. The fallback defaults are `127.0.0.1`, database `job_management`, user `root`, and a blank password. If you have set a MySQL password, provide these environment variables to PHP:

   - `JMS_DB_HOST`
   - `JMS_DB_NAME`
   - `JMS_DB_USER`
   - `JMS_DB_PASSWORD`

   In PowerShell, set the connection details. The password prompt masks your input:

   ```powershell
   $env:JMS_DB_HOST = "127.0.0.1"
   $env:JMS_DB_NAME = "job_management"
   $env:JMS_DB_USER = "root"
   $securePassword = Read-Host "MySQL password" -AsSecureString
   $env:JMS_DB_PASSWORD = (New-Object System.Net.NetworkCredential("", $securePassword)).Password
   Remove-Variable securePassword
   ```

3. Serve this directory from a PHP-enabled web server. For local development, from this directory run:

   ```powershell
   & "C:\xampp\php\php.exe" -S 127.0.0.1:8000
   ```

   If PHP is on your `PATH`, you can use `php -S 127.0.0.1:8000` instead. Then open `http://127.0.0.1:8000`.
4. On first launch, create the initial administrator account using the one-time setup form. There are no default or shared credentials.
5. Sign in as the administrator and add managers and employees. Assign employees to managers before a manager creates assignments.

Uploaded documents are stored in a private `jms-private-storage` folder outside the detected web root by default. To change it, set `JMS_STORAGE_PATH` to a writable private directory. Uploads are limited to 8 MB and PDF, JPG, PNG, TXT, DOCX, and XLSX file types.

## Features

- Role-specific sign-in, server-side authorization, password hashing, CSRF protection, session regeneration, and account activation controls.
- Employee and manager administration, manager-to-employee relationships, profile editing, and password changes.
- Job creation, assignment, editing, status/progress tracking, manager completion approval, comments, assignment history, and private document uploads.
- Search and job status, priority, and deadline filters.
- Dashboard status and monthly activity charts; daily, weekly, and monthly reports; employee performance summaries; Excel-compatible CSV export and browser print-to-PDF.
- In-app assignment, deadline, overdue, status, and approval notifications.
- Workspace name and deadline reminder settings.

For production, serve the app only over HTTPS, use a dedicated least-privilege MySQL account, keep database credentials in the server environment, and back up the database and private document directory.
