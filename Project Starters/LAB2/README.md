# LAB2 Starter

This is a blank microservices scaffold, not a copy of the completed lab. The service endpoints and gateway routes return HTTP 501 until you implement them from the LAB2 handout.

## Start the services

In separate terminals, install dependencies and start each component:

```powershell
cd .\services\user-service
npm install
npm start
```

Repeat for `services\product-service` and `services\order-service`, then start the gateway:

```powershell
cd .\gateway
npm install
npm start
```

The service ports are 5001, 5002, and 5003; the gateway uses 3000. Each service has a working `/ping` starter route. Implement the resource routes, gateway forwarding, health checks, and aggregation yourself. Record your own test requests and observed responses in `../../Word Templates/LAB2-Activity-Template.docx`.

## Completed implementation

The user, product, and order services now return the five-item sample data specified in the activity handout. The gateway forwards requests to each spoke and aggregates their responses.

Verified endpoints:

| Test | URL | Result |
|---|---|---|
| User service | `http://localhost:5001/users` | HTTP 200, 5 users |
| Product service | `http://localhost:5002/products` | HTTP 200, 5 products |
| Order service | `http://localhost:5003/orders` | HTTP 200, 5 orders |
| Dashboard | `http://localhost:3000/api/dashboard` | HTTP 200, 5 of each |
| Status | `http://localhost:3000/api/status` | All services online |
| Gateway users | `http://localhost:3000/api/users` | HTTP 200 |
| Gateway products | `http://localhost:3000/api/products` | HTTP 200 |
| Gateway orders | `http://localhost:3000/api/orders` | HTTP 200 |

## Worksheet answers

**What is Hub-and-Spoke integration?**  
An integration pattern where independent client-facing or downstream services connect through one central hub instead of communicating directly with every other component.

**What is the Hub?**  
The API Gateway on port 3000. It receives client requests, communicates with the spokes, aggregates responses, checks health, and provides a centralized entry point.

**What are the Spokes?**  
The User Service on port 5001 and `/users`, the Product Service on port 5002 and `/products`, and the Order Service on port 5003 and `/orders`.

**Why is this better than Point-to-Point integration?**  
The client and downstream services do not require direct knowledge of every component. The hub centralizes routing, monitoring, security, and aggregation, while spokes can be developed or updated independently.
