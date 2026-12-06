# Deploy PlantPulse to Google Cloud Run

PlantPulse already includes a multi-stage `Dockerfile`. The GitHub Actions workflow at
`.github/workflows/deploy-cloud-run.yml` builds from the repository and deploys the
container to Cloud Run whenever a commit reaches `main`, or when manually started.

This workflow uses **Workload Identity Federation (WIF)**. It does not store a Google
service-account JSON key in GitHub and does not use the Developer Connect GitHub
connection that previously failed while fetching a source read token.

## 1. One-time Google Cloud setup

Run these commands in Cloud Shell or a terminal authenticated to the project owner.
The examples use the existing project:

- Project ID: `plantpulse-ai-prototype-2026`
- Project number: `574018891058`
- GitHub repository: `himanshugupta30062/plantpulse`
- Workload Identity Pool: `github-pool`
- Provider: `github-provider`
- Deployer service account: `github-deployer`
- Existing Cloud Run service: `plantpulse-git`
- Cloud Run region: `me-central1`

Enable the required APIs:

```bash
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  --project=plantpulse-ai-prototype-2026
```

Create the pool and GitHub OIDC provider:

```bash
gcloud iam workload-identity-pools create github-pool \
  --project=plantpulse-ai-prototype-2026 \
  --location=global \
  --display-name="GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc github-provider \
  --project=plantpulse-ai-prototype-2026 \
  --location=global \
  --workload-identity-pool=github-pool \
  --display-name="PlantPulse GitHub repository" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == 'himanshugupta30062/plantpulse' && assertion.ref == 'refs/heads/main'"
```

Create the deployer service account:

```bash
gcloud iam service-accounts create github-deployer \
  --project=plantpulse-ai-prototype-2026 \
  --display-name="GitHub Actions Cloud Run deployer"
```

Allow only this repository's main branch to impersonate it:

```bash
gcloud iam service-accounts add-iam-policy-binding \
  github-deployer@plantpulse-ai-prototype-2026.iam.gserviceaccount.com \
  --project=plantpulse-ai-prototype-2026 \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/574018891058/locations/global/workloadIdentityPools/github-pool/attribute.repository/himanshugupta30062/plantpulse"
```

Grant the deployer the permissions needed to build and deploy:

```bash
for role in roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.writer roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding plantpulse-ai-prototype-2026 \
    --member="serviceAccount:github-deployer@plantpulse-ai-prototype-2026.iam.gserviceaccount.com" \
    --role="$role"
done
```

The workflow uses the project's default Compute Engine service account as the Cloud
Run runtime identity unless the service is already configured with another identity.
Allow the deployer to attach that runtime identity:

```bash
gcloud iam service-accounts add-iam-policy-binding \
  574018891058-compute@developer.gserviceaccount.com \
  --project=plantpulse-ai-prototype-2026 \
  --member="serviceAccount:github-deployer@plantpulse-ai-prototype-2026.iam.gserviceaccount.com" \
  --role=roles/iam.serviceAccountUser
```

If Cloud Build reports that its build service account lacks permission, grant the
Cloud Build service account the specific role named in that error; do not grant broad
Owner or Editor access as a workaround.

## 2. GitHub Actions configuration

The workflow has safe defaults for the project, WIF provider, deployer service account,
Cloud Run service, and region listed above. You do not need to create GitHub variables
for these values unless you want to override them.

Optional overrides can be added in **GitHub → Settings → Secrets and variables →
Actions → Variables**:

| Variable | Default value |
| --- | --- |
| `GCP_PROJECT_ID` | `plantpulse-ai-prototype-2026` |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/574018891058/locations/global/workloadIdentityPools/github-pool/providers/github-provider` |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `github-deployer@plantpulse-ai-prototype-2026.iam.gserviceaccount.com` |
| `CLOUD_RUN_SERVICE` | `plantpulse-git` |
| `CLOUD_RUN_REGION` | `me-central1` |

The one-time Google Cloud WIF setup in section 1 must still exist. The workflow uses
these defaults to authenticate; it cannot create the pool, provider, service account,
or IAM bindings automatically.

Before deploying, the workflow verifies that the target Cloud Run service exists in
the configured project and region. It fails rather than silently creating a second
service if the target cannot be found.

## 3. Keep Gemini credentials in Cloud Run

Do not add `GEMINI_API_KEY` to this repository or to workflow YAML. The workflow attaches the existing Secret Manager version as `GEMINI_API_KEY` and
sets `NODE_ENV=production` plus `GEMINI_LIVE_MODEL=gemini-3.5-transcribe-live`.
It does not write the Gemini key into the repository or workflow source.

## 4. Deploy

After the workflow file is merged to `main`, open **GitHub → Actions → Deploy
PlantPulse to Cloud Run → Run workflow**. Subsequent pushes to `main` deploy
automatically.

Verify the deployed service by opening its URL and checking `/api/health`. A healthy
response contains `"ok": true`.

## Prototype data note

The current app stores demo state in a local JSON file. Cloud Run's container
filesystem is not durable across replacement instances or deployments. Treat records
as demo data; use a managed database before relying on persistent operational records.
