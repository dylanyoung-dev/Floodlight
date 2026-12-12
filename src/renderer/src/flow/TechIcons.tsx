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

// Kept in step with LOGO and AWS_PARTS in layout.ts, which leave room for these in the chips.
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
const AWS: Record<string, string> = { AWS: awsIcon, DynamoDB: dynamodbIcon, S3: s3Icon, SES: sesIcon, KMS: kmsIcon, 'AWS Lambda': lambdaIcon, RDS: rdsIcon, SQS: sqsIcon, SNS: snsIcon }
// With a specific AWS service there, the plain AWS logo adds nothing.
const shown = (stack: string[]): string[] => (stack.some((s) => s !== 'AWS' && AWS[s]) ? stack.filter((s) => s !== 'AWS') : stack)
export const hasLogo = (s: string): boolean => !!(BRAND[s] || AWS[s])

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
  for (const s of shown(tech.stack)) {
    const b = BRAND[s]
    const aws = AWS[s]
    if (!b && !aws && !labels) continue // no logo: named in the tooltip, and in the detail pane
    parts.push({
      key: s,
      label: aws && s !== 'AWS' && !s.startsWith('AWS') ? `AWS ${s}` : s,
      icon: aws ? (
        <img src={aws} width={size} height={size} alt="" className="block rounded-[2px]" />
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

// One icon for a node, for the compact nodes of the flow view: its most specific service (AWS Lambda over
// AWS), else its first logo, else its type's icon.
export function MainIcon({ tech, size = 28 }: { tech?: Tech; size?: number }): JSX.Element {
  const stack = tech?.stack ?? []
  const aws = stack.find((s) => AWS[s] && s !== 'AWS') ?? stack.find((s) => AWS[s])
  if (aws) return <img src={AWS[aws]} width={size} height={size} alt="" className="block rounded-[2px]" />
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
