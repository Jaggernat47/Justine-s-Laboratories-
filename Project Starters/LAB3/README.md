# LAB3 Starter

This project contains the completed LAB3 role-based login and REST CRUD implementation.

Run `npm install` and `npm start`, then open `http://localhost:3000/login.html`.

## Implemented features

- In-memory users with bcrypt password hashing
- Full user CRUD under `/api/users`
- Role-based login through `POST /api/login`
- Client-side login validation
- Admin, staff, and user dashboards with `sessionStorage`
- Duplicate-email and case-insensitive email checks
- Passwords excluded from every API response

## Clean verification results

| Test | Result |
|---|---|
| GET `/api/users` before creation | 200, `[]` |
| Create admin, staff, and user | 201 for all three |
| Admin login | 200, `/admin.html` |
| Staff login | 200, `/staff.html` |
| User login | 200, `/user.html` |
| Wrong password and unknown email | 401 with generic error |
| Missing password | 400 |
| Duplicate email, including uppercase | 409 |
| GET user ID 1 | 200 |
| PUT user ID 3 | 200 |
| DELETE user ID 3 | 204 |
| GET deleted user ID 3 | 404 |
| GET `/login.html` | 200 |
