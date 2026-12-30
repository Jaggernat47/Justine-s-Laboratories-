# LAB4 Starter

This project contains the completed LAB4 database-backed RBAC integration.

Configure `.env` for your local MySQL credentials, then run `npm install` and `npm start`. Open `http://localhost:3000/login.html`.

The server creates the `role_login_db` database and required tables automatically if the MySQL account has permission. Redis is optional at startup: Socket.IO provides direct live events, while Redis Pub/Sub is used when Memurai or Redis is running.
