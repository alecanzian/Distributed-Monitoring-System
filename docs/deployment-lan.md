# Running on several devices on one LAN

This runs the smallest version across two Linux machines on the same network. One device is the **central** side (collector, API and UI). The other is a **site** (aggregator and simulated agents). Both need Docker. How sites and agents join is described in `enrollment.md`.

## 1. Central device

1. Find its address on the LAN:
   ```
   ip addr
   ```
   Look for the address on your Wi-Fi or Ethernet interface, for example `192.168.1.50`.
2. Give it a fixed address by reserving it in your router's DHCP settings.
3. If a firewall is active (`sudo ufw status`), allow ports 3000 and 3001 from your LAN. If no firewall is active, nothing is needed.
4. Create the admin key:
   ```
   cd deploy/central
   cp central.env.example central.env   # then replace ADMIN_KEY with a long random value
   docker compose up --build -d
   ```
   Open `http://<central-ip>:3000` from any device on the network. It stays empty until a site is provisioned and running.

## 2. Provision a site

Open the central UI at `http://<central-ip>:3000`, expand **Add a site**, and fill in the form with the admin key from `central.env`. The form creates the site and its machines and offers `site.env` for download. Copy the file to the site device, in `deploy/site/`.

Command-line alternative, Docker only, run on the central device from the project's root folder:

```
docker compose --profile tools run --rm --user "$(id -u):$(id -g)" provision http://localhost:3001 site-b machine-01 machine-02 --out /work/deploy/site/site.env --collector-url http://<central-ip>:3001
```

Tokens are single-use and expire after 24 h. Keep `site.env` private.

## 3. Site device

1. Copy `site.env` to `deploy/site/` on the site device.
2. Start the site:
   ```
   cd deploy/site
   docker compose up --build -d
   ```

The aggregator enrolls with the central side using its token. Each agent enrolls through the aggregator. The site device makes only outbound connections, so it needs no open ports.

## 4. Check it works

- `docker compose logs -f aggregator agents` shows the enrollment and then the sample flow, with no errors.
- In the UI, the machines of the site appear within about 10 seconds.

## 5. Stop and restart

```
docker compose down
docker compose up -d
```

A restart does not need new tokens: the site and agents keep their credentials in `./data`. Do not delete `./data` unless you want the site enrolled again, which needs a new site on the central side.

## Notes

- The compose files in `deploy/` and the root `docker-compose.yml` (single-machine dev) build the same image. The root file is described in `enrollment.md`.
- Service names such as `collector` only work inside one compose network. Across devices, the central address comes from `COLLECTOR_URL` in `site.env`.
- The smallest version does not buffer data. If the central device is down, data from the site during that time is lost. Buffering and replay belong to the real version.
- Credentials travel in plain HTTP on the LAN. TLS comes with the real version (ADR-012).
