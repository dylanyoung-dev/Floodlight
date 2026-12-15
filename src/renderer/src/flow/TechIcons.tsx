import {
  Activity,
  Archive,
  Bot,
  Box,
  CreditCard,
  Database,
  FileText,
  FlaskConical,
  Globe,
  KeyRound,
  Layers,
  ListChecks,
  Mail,
  MessagesSquare,
  Package,
  Route,
  Server,
  ShieldCheck,
  Sparkles,
  SquareFunction,
  Zap,
  type LucideIcon
} from 'lucide-react'
import {
  siAnthropic,
  siAstro,
  siClerk,
  siCloudflare,
  siCloudflareworkers,
  siVercel,
  siNetlify,
  siFlydotio,
  siRender,
  siGooglecloud,
  siExpress,
  siFirebase,
  siFastify,
  siHono,
  siNeon,
  siNextdotjs,
  siNuxt,
  siPlanetscale,
  siPostgresql,
  siReact,
  siRedis,
  siRemix,
  siSanity,
  siSentry,
  siStripe,
  siSupabase,
  siSvelte,
  siVite,
  type SimpleIcon
} from 'simple-icons'
import type { Tech } from '../../../shared/types'
import { cn } from '@/lib/utils'
// AWS's own Architecture Icons (aws.amazon.com/architecture/icons), for diagrams like this one.
import awsIcon from '../assets/tech/aws/aws.svg'
import dynamodbIcon from '../assets/tech/aws/dynamodb.svg'
import kmsIcon from '../assets/tech/aws/kms.svg'
import lambdaIcon from '../assets/tech/aws/lambda.svg'
import rdsIcon from '../assets/tech/aws/rds.svg'
import s3Icon from '../assets/tech/aws/s3.svg'
import sesIcon from '../assets/tech/aws/ses.svg'
import snsIcon from '../assets/tech/aws/sns.svg'
import sqsIcon from '../assets/tech/aws/sqs.svg'
// Microsoft's Azure Architecture Icons (learn.microsoft.com/azure/architecture/icons).
import azureIcon from '../assets/tech/azure/azure.svg'
import azFunctionsIcon from '../assets/tech/azure/functions.svg'
import azAppServiceIcon from '../assets/tech/azure/app-service.svg'
import azStaticIcon from '../assets/tech/azure/static-web-apps.svg'
import azContainerAppsIcon from '../assets/tech/azure/container-apps.svg'
import azAksIcon from '../assets/tech/azure/aks.svg'
import azSqlIcon from '../assets/tech/azure/sql.svg'
import azCosmosIcon from '../assets/tech/azure/cosmos-db.svg'
import azPostgresIcon from '../assets/tech/azure/postgresql.svg'
import azRedisIcon from '../assets/tech/azure/redis.svg'
import azStorageIcon from '../assets/tech/azure/storage.svg'
import azServiceBusIcon from '../assets/tech/azure/service-bus.svg'
import azEventGridIcon from '../assets/tech/azure/event-grid.svg'
import azEventHubsIcon from '../assets/tech/azure/event-hubs.svg'
import azKeyVaultIcon from '../assets/tech/azure/key-vault.svg'
import azOpenAiIcon from '../assets/tech/azure/openai.svg'
import azApimIcon from '../assets/tech/azure/api-management.svg'
import azFrontDoorIcon from '../assets/tech/azure/front-door.svg'
import azInsightsIcon from '../assets/tech/azure/application-insights.svg'
import azLogicAppsIcon from '../assets/tech/azure/logic-apps.svg'
// Google Cloud's own product icons (cloud.google.com/icons).
import gcRunIcon from '../assets/tech/gcp/cloud-run.svg'
import gcFunctionsIcon from '../assets/tech/gcp/cloud-functions.svg'
import gcAppEngineIcon from '../assets/tech/gcp/app-engine.svg'
import gcGkeIcon from '../assets/tech/gcp/gke.svg'
import gcComputeIcon from '../assets/tech/gcp/compute-engine.svg'
import gcSqlIcon from '../assets/tech/gcp/cloud-sql.svg'
import gcFirestoreIcon from '../assets/tech/gcp/firestore.svg'
import gcSpannerIcon from '../assets/tech/gcp/spanner.svg'
import gcBigtableIcon from '../assets/tech/gcp/bigtable.svg'
import gcBigQueryIcon from '../assets/tech/gcp/bigquery.svg'
import gcStorageIcon from '../assets/tech/gcp/cloud-storage.svg'
import gcPubSubIcon from '../assets/tech/gcp/pubsub.svg'
import gcMemorystoreIcon from '../assets/tech/gcp/memorystore.svg'
import gcSecretsIcon from '../assets/tech/gcp/secret-manager.svg'
import gcKmsIcon from '../assets/tech/gcp/kms.svg'
import gcVertexIcon from '../assets/tech/gcp/vertex-ai.svg'
import gcTasksIcon from '../assets/tech/gcp/cloud-tasks.svg'
import gcSchedulerIcon from '../assets/tech/gcp/cloud-scheduler.svg'
import { CLOUD_PARTS, shownStack } from './clouds'

// What a section is, as icons: a general one for its type (database, web app, worker…), then a logo for
// each part of its stack (Next.js, Neon, Cloudflare…). The text is in the tooltip and the detail pane.

const TYPE_ICON: Record<string, LucideIcon> = {
  'Web app': Globe,
  Website: Globe,
  Worker: Zap,
  'MCP server': Bot,
  Functions: SquareFunction,
  API: Server,
  'API routes': Route,
  Library: Package,
  'Lint rules': ListChecks,
  'Test suite': FlaskConical,
  Database,
  'Big data': Archive,
  Email: Mail,
  Keys: KeyRound,
  Queue: MessagesSquare,
  Auth: ShieldCheck,
  AI: Sparkles,
  CMS: FileText,
  Payments: CreditCard,
  Cache: Layers,
  Monitoring: Activity
}

// Kept in step with LOGO in layout.ts and the names in clouds.ts, which leave room for these in the chips.
const BRAND: Record<string, SimpleIcon> = {
  'Next.js': siNextdotjs,
  'Cloudflare Workers': siCloudflareworkers,
  Cloudflare: siCloudflare,
  // hosts (a deployment's)
  Vercel: siVercel,
  Netlify: siNetlify,
  'Fly.io': siFlydotio,
  Render: siRender,
  'Google Cloud': siGooglecloud,
  Firebase: siFirebase,
  Neon: siNeon,
  Postgres: siPostgresql,
  Supabase: siSupabase,
  PlanetScale: siPlanetscale,
  React: siReact,
  Vite: siVite,
  Remix: siRemix,
  Astro: siAstro,
  Nuxt: siNuxt,
  SvelteKit: siSvelte,
  Hono: siHono,
  Express: siExpress,
  Fastify: siFastify,
  Clerk: siClerk,
  Anthropic: siAnthropic,
  Sanity: siSanity,
  Stripe: siStripe,
  Redis: siRedis,
  Sentry: siSentry
}
// The clouds' own service icons (Google Cloud's plain logo is in BRAND).
const CLOUD: Record<string, string> = {
  AWS: awsIcon,
  DynamoDB: dynamodbIcon,
  S3: s3Icon,
  SES: sesIcon,
  KMS: kmsIcon,
  'AWS Lambda': lambdaIcon,
  RDS: rdsIcon,
  SQS: sqsIcon,
  SNS: snsIcon,
  Azure: azureIcon,
  'Azure Functions': azFunctionsIcon,
  'App Service': azAppServiceIcon,
  'Static Web Apps': azStaticIcon,
  'Container Apps': azContainerAppsIcon,
  AKS: azAksIcon,
  'Azure SQL': azSqlIcon,
  'Cosmos DB': azCosmosIcon,
  'Azure Database for PostgreSQL': azPostgresIcon,
  'Azure Cache for Redis': azRedisIcon,
  'Blob Storage': azStorageIcon,
  'Service Bus': azServiceBusIcon,
  'Event Grid': azEventGridIcon,
  'Event Hubs': azEventHubsIcon,
  'Key Vault': azKeyVaultIcon,
  'Azure OpenAI': azOpenAiIcon,
  'API Management': azApimIcon,
  'Front Door': azFrontDoorIcon,
  'Application Insights': azInsightsIcon,
  'Logic Apps': azLogicAppsIcon,
  'Cloud Run': gcRunIcon,
  'Cloud Functions': gcFunctionsIcon,
  'App Engine': gcAppEngineIcon,
  GKE: gcGkeIcon,
  'Compute Engine': gcComputeIcon,
  'Cloud SQL': gcSqlIcon,
  Firestore: gcFirestoreIcon,
  'Cloud Spanner': gcSpannerIcon,
  Bigtable: gcBigtableIcon,
  BigQuery: gcBigQueryIcon,
  'Cloud Storage': gcStorageIcon,
  'Pub/Sub': gcPubSubIcon,
  Memorystore: gcMemorystoreIcon,
  'Secret Manager': gcSecretsIcon,
  'Cloud KMS': gcKmsIcon,
  'Vertex AI': gcVertexIcon,
  'Cloud Tasks': gcTasksIcon,
  'Cloud Scheduler': gcSchedulerIcon
}
export const hasLogo = (s: string): boolean => !!(BRAND[s] || CLOUD[s])

// Logos drawn in black or near-black (Next.js, Anthropic) would vanish on the dark canvas: draw those light.
function fill(hex: string): string {
  const n = parseInt(hex, 16)
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  // Near-black brands take the text color, so they show on dark and light.
  return lum < 0.35 ? 'var(--foreground)' : `#${hex}`
}

const PART = 'inline-flex items-center gap-[5px]'
const LABELLED = 'rounded-full border border-[var(--c-3a3a3a)] py-[3px] pr-[9px] pl-[7px] text-xs text-[var(--c-c9c9c4)]'

// How many logos a compact row shows (brands, plus one "aws" badge), so the layout can leave room.
export default function TechIcons({ tech, size = 12, labels = false, className }: { tech?: Tech; size?: number; labels?: boolean; className?: string }): JSX.Element | null {
  if (!tech) return null
  const Type = tech.type ? (TYPE_ICON[tech.type] ?? Box) : undefined
  const parts: { key: string; label: string; icon: JSX.Element }[] = []
  for (const s of shownStack(tech.stack)) {
    const b = BRAND[s]
    const img = CLOUD[s]
    if (!b && !img && !labels) continue // no logo: named in the tooltip, and in the detail pane
    parts.push({
      key: s,
      label: CLOUD_PARTS[s] === 'AWS' && s !== 'AWS' && !s.startsWith('AWS') ? `AWS ${s}` : s,
      icon: img ? (
        <img src={img} width={size} height={size} alt="" className="block rounded-[2px]" />
      ) : b ? (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d={b.path} fill={fill(b.hex)} />
        </svg>
      ) : (
        <span className="text-[9px] leading-none font-semibold text-[var(--c-c9c9c4)]">{s}</span>
      )
    })
  }
  const title = [tech.type, ...tech.stack].filter(Boolean).join(' · ')
  return (
    <span className={cn('inline-flex items-center gap-1.5', labels ? 'flex-wrap leading-none' : 'leading-[0]', className)} title={title} aria-label={title}>
      {Type && (
        <span className={cn(PART, 'text-[var(--c-c9c9c4)]', labels && cn(LABELLED, 'border-lime-dim text-lime'))}>
          <Type size={size} strokeWidth={2} aria-hidden="true" />
          {labels && <span>{tech.type}</span>}
        </span>
      )}
      {parts.map((p) => (
        <span key={p.key} className={cn(PART, labels && LABELLED)}>
          {p.icon}
          {labels && p.icon.type !== 'span' && <span>{p.label}</span>}
        </span>
      ))}
    </span>
  )
}

// One icon for a node, for the compact nodes of the flow view: its most specific cloud service (AWS Lambda
// over AWS, Cloud Run over Google Cloud), else its first logo, else its type's icon.
export function MainIcon({ tech, size = 28 }: { tech?: Tech; size?: number }): JSX.Element {
  const stack = tech?.stack ?? []
  const cloud = stack.find((s) => CLOUD[s] && CLOUD_PARTS[s] !== s) ?? stack.find((s) => CLOUD[s])
  if (cloud) return <img src={CLOUD[cloud]} width={size} height={size} alt="" className="block rounded-[2px]" />
  // a specific service first, then a framework, and the host it runs on last (a deployment shows its host)
  const HOSTS = ['Vercel', 'Netlify', 'Fly.io', 'Render', 'Google Cloud']
  const brand = stack.find((s) => BRAND[s] && !['Next.js', 'React', 'Vite', ...HOSTS].includes(s)) ?? stack.find((s) => BRAND[s] && !HOSTS.includes(s)) ?? stack.find((s) => BRAND[s])
  if (brand)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path d={BRAND[brand].path} fill={fill(BRAND[brand].hex)} />
      </svg>
    )
  const Type = (tech?.type && TYPE_ICON[tech.type]) || Box
  return <Type size={size} strokeWidth={1.6} aria-hidden="true" />
}
