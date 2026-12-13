# GitHub Actions Secrets Required

Add these in: GitHub repo → Settings → Secrets and variables → Actions

| Secret | Value |
|--------|-------|
| `VPS_HOST` | `2.24.194.112` |
| `SSH_PRIVATE_KEY` | Contents of your VPS private key (`cat ~/.ssh/id_rsa`) |

The deploy workflow triggers on every push to `main` and runs `deploy.sh` via SSH.
