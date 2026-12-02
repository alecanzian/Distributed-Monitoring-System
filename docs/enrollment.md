# Enrollment: how sites and agents join the system

Status: **implemented on `lan-deployment`** for the smallest version (HTTP). The MQTT-based design in `architecture.md` replaces the transport later, and the enrollment rules stay the same.

## Why

Sites and agents should run a generic image and need no hand-written configuration. An operator creates the site and its machines on the central side. Each device then receives its configuration when it enrolls, and it connects out to the central side. Nothing needs a fixed IP, and sites behind NAT work.

## Flow

1. **Operator creates a site.** `POST /admin/sites` with the admin key returns a one-time site token. The token expires after 24 h.
2. **Operator creates the machines of that site.** `POST /admin/sites/{site}/agents` returns a one-time token for each machine.
3. **The aggregator enrolls.** On start it sends its site token to `POST /enroll/site`. The central side marks the token used and returns a site credential. The aggregator keeps that credential in its state file.
4. **Each agent enrolls through its local aggregator.** The agent sends its token to `POST /enroll/agent` on the aggregator. The aggregator forwards it to the central side, which returns the agent's configuration (site, machine ID, interval) and an agent credential. The aggregator keeps a record of that credential, and the agent keeps its configuration on disk.
5. **Data flows out.** Agents send samples to the aggregator with their credential. The aggregator forwards batches to the collector with the site credential. The collector accepts a batch only if the site credential matches and every sample belongs to a machine of that site.

Tokens are single-use. A used or expired token is refused, and an unknown machine can't send data.

## What the operator does

Create the site from the web UI: open **Add a site**, enter the admin key, the site name, the address the site device uses to reach the central device, and the machine names. The UI creates the site and its machines and offers `site.env` for download. Copy that file to the site device and start the site stack.

The same can be done from the command line, with Docker only, on the central device (it has the project folder and Docker):

```
docker compose --profile tools run --rm --user "$(id -u):$(id -g)" provision http://localhost:3001 site-b machine-01 machine-02 --out /work/deploy/site/site.env --collector-url http://<central-ip>:3001
```

The browser keeps the admin key only for the current tab session, and the UI server forwards it to the collector without storing it.

## Security

- **Admin key:** required for `/admin/*`, compared in constant time. If it isn't set, the admin API is disabled.
- **Tokens and credentials:** random 24–32 byte values. The central side and the aggregator store only their SHA-256 hashes, not the values. The agent and the aggregator state files do contain their own credentials, so those files must not be shared.
- **Scope:** a site credential can only send samples for its own site, and an agent's samples are accepted only for its own machine.
- **Not yet:** TLS between components and users, user login for the UI, and rate limits on enrollment. These come with ADR-012.

## Limits of this slice

- A reinstalled device can't re-enroll yet; the operator must create a new site or machine. Re-issuing tokens is the next step.
- The configuration is fixed at enrollment. Pushing later changes to running sites is not built.
- Enrollment and data use HTTP; MQTT and retained configuration messages come with the real version.
- The registry is saved to a JSON file on the central side. It's enough for the LAN test, but it's not a database.
