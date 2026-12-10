# InBlack Top-Up Platform

## à¸§à¸´à¸˜à¸µà¸£à¸±à¸™ (development)
```sh
docker compose up --build
```
- Web: http://localhost:8080/
- API health: http://localhost:8080/healthz à¹à¸¥à¸° http://localhost:8080/readyz
- Mock-pay: http://localhost:8081/
- Mock-game: http://localhost:8082/
- Mailpit UI: http://localhost:8025/ (SMTP port 1025)
- PostgreSQL host port 5433

Compose à¸¡à¸µ postgres, redis, api-1, api-2, proxy, worker, mock-pay, mock-game,
web à¹à¸¥à¸° mailpit. Web à¹€à¸£à¸µà¸¢à¸ API à¸œà¹ˆà¸²à¸™ proxy; API à¸—à¸±à¹‰à¸‡à¸ªà¸­à¸‡à¹ƒà¸Šà¹‰à¸à¸²à¸™à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹€à¸”à¸µà¸¢à¸§à¸à¸±à¸™.
à¸£à¸«à¸±à¸ªà¸œà¹ˆà¸²à¸™/secret à¸•à¸±à¹‰à¸‡à¸•à¹‰à¸™à¹€à¸›à¹‡à¸™à¸„à¹ˆà¸² development à¹€à¸—à¹ˆà¸²à¸™à¸±à¹‰à¸™ à¹„à¸¡à¹ˆà¹ƒà¸Šà¹ˆà¸£à¸°à¸šà¸šà¹€à¸‡à¸´à¸™à¸ˆà¸£à¸´à¸‡.

## à¸ªà¸–à¸²à¸™à¸°à¸‡à¸²à¸™
- [x] à¸£à¸°à¸šà¸šà¸˜à¸¸à¸£à¸à¸£à¸£à¸¡à¸«à¸¥à¸±à¸ P0.1â€“P0.4 (à¸œà¹ˆà¸²à¸™ Windows regression tests)
- [x] à¹‚à¸„à¸£à¸‡ Next.js App Router à¹à¸¥à¸° Mailpit à¹ƒà¸™ Compose
- [ ] à¸¢à¸·à¸™à¸¢à¸±à¸™ Compose 10 services, SMTP à¹à¸¥à¸° clean-volume test à¸šà¸™ Windows (P0.5)
- [ ] à¸«à¸™à¹‰à¸² checkout/track order à¹à¸¥à¸° SSE
- [ ] OTP, Admin UI, reconciliation report, security hardening à¹à¸¥à¸°à¹€à¸­à¸à¸ªà¸²à¸£à¸ªà¹ˆà¸‡à¸‡à¸²à¸™à¸‰à¸šà¸±à¸šà¹€à¸•à¹‡à¸¡

à¸‚à¸±à¹‰à¸™à¸•à¸­à¸™à¸—à¸”à¸ªà¸­à¸š: [P0.5 Compose](docs/P0-compose-test.md)

