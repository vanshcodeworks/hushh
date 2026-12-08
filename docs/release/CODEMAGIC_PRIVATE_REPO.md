# Codemagic with a private GitHub repository

You do not need a paid plan for a public repo path — Codemagic clones private
repos over SSH using a deploy key you generate.

## 1. Generate a key pair (locally)

```bash
ssh-keygen -t ed25519 -a 100 -f codemagic_key -N "" -C "codemagic"
```

- `codemagic_key` — private key (paste into Codemagic)
- `codemagic_key.pub` — public key (add to GitHub)
- Never commit either file. Both are already covered by `.gitignore` patterns
  for keys; verify with `git status --porcelain`.

## 2. Add the public key to the repository

Repository → Settings → Deploy keys → Add deploy key

- Title: `Codemagic`
- Key: contents of `codemagic_key.pub`
- **Allow write access: OFF** (Codemagic only needs read)

## 3. Add the repository to Codemagic

Codemagic → Applications → Add application → **Add any cloud-based or
self-hosted Git repository via URL**

| Field | Value |
|---|---|
| Repository access | **Private repository** |
| Repository URL | `git@github.com:vanshcodeworks/hushh.git` |
| Project type | **React Native** |

When Codemagic asks for access, upload `codemagic_key` (the private key).
Leave the passphrase empty — the key was generated with `-N ""`.

## 4. Environment variables to set in Codemagic

App → Environment variables (mark every one **secure**):

| Name | Value |
|---|---|
| `EXPO_PUBLIC_API_URL` | `https://<ip>.nip.io` or `https://api.<domain>` |
| `EXPO_PUBLIC_WS_URL` | `wss://<ip>.nip.io` or `wss://api.<domain>` |
| `EXPO_PUBLIC_APP_ENV` | `production` |

Codemagic substitutes these into the build; `app.config.ts` reads them at build
time, so the APK contains the production API URL.

## 5. Release signing

The `release-apk` workflow expects:

| Variable | Meaning |
|---|---|
| `CM_KEYSTORE_PATH` | uploaded keystore file (Codemagic → Groups → Code signing identities) |
| `CM_KEYSTORE_PASSWORD` | keystore password |
| `CM_KEY_ALIAS` | key alias |
| `CM_KEY_PASSWORD` | key password |

Generate a keystore locally when you are ready:

```bash
keytool -genkeypair -v -keystore hushh-release.jks \
  -alias hushh -keyalg RSA -keysize 2048 -validity 10000
```

Upload the `.jks` file itself, never the passwords in the repo.

## 6. Trigger

Push to `main` → the `debug-apk` workflow runs automatically and produces an
installable APK you can download from the build artifacts page.