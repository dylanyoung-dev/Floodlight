// The cloud services that have their provider's own icon, by the cloud they belong to. The images are in
// TechIcons; this is only names, so the layout can count them without loading any.
export type Cloud = 'AWS' | 'Azure' | 'Google Cloud'
const of = (cloud: Cloud, names: string[]): [string, Cloud][] => names.map((n) => [n, cloud])

export const CLOUD_PARTS: Record<string, Cloud> = Object.fromEntries([
  ...of('AWS', ['AWS', 'DynamoDB', 'S3', 'SES', 'KMS', 'AWS Lambda', 'RDS', 'SQS', 'SNS']),
  ...of('Azure', ['Azure', 'Azure Functions', 'App Service', 'Static Web Apps', 'Container Apps', 'AKS', 'Azure SQL', 'Cosmos DB', 'Azure Database for PostgreSQL', 'Azure Cache for Redis', 'Blob Storage', 'Service Bus', 'Event Grid', 'Event Hubs', 'Key Vault', 'Azure OpenAI', 'API Management', 'Front Door', 'Application Insights', 'Logic Apps']),
  ...of('Google Cloud', ['Google Cloud', 'Cloud Run', 'Cloud Functions', 'App Engine', 'GKE', 'Compute Engine', 'Cloud SQL', 'Firestore', 'Cloud Spanner', 'Bigtable', 'BigQuery', 'Cloud Storage', 'Pub/Sub', 'Memorystore', 'Secret Manager', 'Cloud KMS', 'Vertex AI', 'Cloud Tasks', 'Cloud Scheduler'])
])

// With a specific service of a cloud there (AWS Lambda, Cloud Run), the cloud's own logo adds nothing.
export const shownStack = (stack: string[]): string[] => stack.filter((s) => !(CLOUD_PARTS[s] === s && stack.some((x) => x !== s && CLOUD_PARTS[x] === s)))
