# Running on several devices on one LAN

This runs the smallest version across two Linux machines on the same network. One device is the **central** side (collector and UI). The other is a **site** (aggregator and simulated agents). Both need Docker.

## 1. Prepare the central device

1. Find its address on the LAN:
   ```
   ip addr
   ```
   Look for the address on your Wi-Fi or Ethernet interface, for example `192.168.1.50`.
2. Give it a fixed address by reserving it in your router's DHCP settings, so it doesn't change.
3. If a firewall is active (`sudo ufw status`), allow ports 3000 and 3001 from your LAN. If no firewall is active, nothing is needed.

Start the central side:

```
cd deploy/central
docker compose up --build -d
```

Open `http://<central-ip>:3000` from any device on the network to see the UI. It will be empty until a site is running.

## 2. Prepare each site device

1. Copy the example configuration:
   ```
   cd deploy/site
   cp site.env.example site.env
   ```
2. Edit `site.env` and set `COLLECTOR_URL` to the central device's address:
   ```
   COLLECTOR_URL=http://192.168.1.50:3001
   ```
   Set `SITE` to a unique name for this site, for example `site-b`.
3. Start the site:
   ```
   docker compose up --build -d
   ```

Each site device needs only outbound access to the central device. No inbound ports are required on the site.

## 3. Check it works

- On the site device, check the logs:
  ```
  docker compose logs -f aggregator agents
  ```
  Messages from the agents and the aggregator should appear without errors.
- In the UI, the machines of that site should appear within about 10 seconds.

## 4. Stop

```
docker compose down
```

Run this in the same folder you started from (`deploy/central` or `deploy/site`).

## Notes

- The compose files in `deploy/` build the same image as the root `docker-compose.yml`. The root file is still the single-machine dev setup, with everything on one host.
- Service names such as `collector` only work inside one compose network. Across devices, the central address comes from `COLLECTOR_URL`.
- The smallest version does not buffer data. If the central device is down, data from the site during that time is lost. Buffering and replay belong to the real version.
