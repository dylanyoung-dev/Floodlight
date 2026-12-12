import { useEffect, useState } from 'react'
import type { Settings, Theme, UpdateState } from '../../../shared/types'
import { FolderOpen, Monitor, Moon, RefreshCw, Sun } from 'lucide-react'
import ClaudeSettings from './ClaudeSettings'
import PageHeader from './PageHeader'
import { PageBody, Row, Rows, Section } from './page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { lineShow, lineStyle } from '../flow/FlowMap'

interface Props {
  settings: Settings | null
  onChange: (s: Settings) => void
}

// This device's settings, the same for every workspace. Each workspace's own are in its configuration.
export default function SettingsView({ settings, onChange }: Props): JSX.Element {
  const [update, setUpdate] = useState<UpdateState | null>(null)
  useEffect(() => {
    void window.floodlight.getUpdateState().then(setUpdate)
    return window.floodlight.onUpdateState(setUpdate)
  }, [])

  const [style, setStyle] = useState(lineStyle)
  const [show, setShow] = useState(lineShow)
  const pickStyle = (v: typeof style): void => (setStyle(v), localStorage.setItem('floodlight.lineStyle', v))
  const pickShow = (v: typeof show): void => (setShow(v), localStorage.setItem('floodlight.lines', v))

  const setTarget = async (runTarget: Settings['runTarget']): Promise<void> => onChange(await window.floodlight.saveSettings({ runTarget }))

  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <PageHeader title="Settings">
        <span className="text-[13px] text-muted-foreground">This device, for every workspace</span>
      </PageHeader>
      <PageBody>
        <Section title="Appearance" description="This device's look. Match system follows Windows' light or dark setting.">
          <ToggleGroup type="single" value={settings?.theme ?? 'dark'} onValueChange={(v) => v && void window.floodlight.saveSettings({ theme: v as Theme }).then(onChange)}>
            <ToggleGroupItem value="dark">
              <Moon />
              Dark
            </ToggleGroupItem>
            <ToggleGroupItem value="light">
              <Sun />
              Light
            </ToggleGroupItem>
            <ToggleGroupItem value="system">
              <Monitor />
              Match system
            </ToggleGroupItem>
          </ToggleGroup>
        </Section>
        <DeviceSettings settings={settings} onChange={onChange} />
        <Section title="Run specs on">
          <ToggleGroup type="single" value={settings?.runTarget ?? 'local'} onValueChange={(v) => v && void setTarget(v as Settings['runTarget'])}>
            <ToggleGroupItem value="local">Local</ToggleGroupItem>
            <ToggleGroupItem value="uat">UAT</ToggleGroupItem>
          </ToggleGroup>
        </Section>
        <Section title="Layer maps" description="How lines are drawn on the Audiences and Layers maps.">
          <Rows>
            <Row label="Lines">
              <ToggleGroup type="single" value={style} onValueChange={(v) => v && pickStyle(v as typeof style)}>
                <ToggleGroupItem value="curved">Curved</ToggleGroupItem>
                <ToggleGroupItem value="straight">Straight</ToggleGroupItem>
              </ToggleGroup>
            </Row>
            <Row label="Show">
              <ToggleGroup type="single" value={show} onValueChange={(v) => v && pickShow(v as typeof show)}>
                <ToggleGroupItem value="focus" title="Every line grey; a node's own light up when you hover or select it">
                  Links on hover
                </ToggleGroupItem>
                <ToggleGroupItem value="groups" title="One line per pair of groups until you pick something">
                  Links between groups
                </ToggleGroupItem>
                <ToggleGroupItem value="all" title="Every line in colour">
                  All links
                </ToggleGroupItem>
              </ToggleGroup>
            </Row>
          </Rows>
        </Section>
        <ClaudeSettings settings={settings} onChange={onChange} />
        <Section title="Data" description="This device's settings, its live test data and saved flows are kept in Floodlight's data folder. Workspace files are wherever you put them.">
          <Rows>
            <Row label={<span className="font-mono text-xs">%APPDATA%\floodlight</span>}>
              <Button variant="outline" size="sm" onClick={() => window.floodlight.openDataFolder()}>
                <FolderOpen />
                Open folder
              </Button>
            </Row>
          </Rows>
        </Section>
        <Section title="About">
          <Rows>
            <Row label={`Floodlight ${update?.version ?? ''}`} hint={updateText(update)}>
              <Button variant="outline" size="sm" disabled={update?.status === 'dev'} onClick={() => window.floodlight.checkForUpdates().then(setUpdate)}>
                <RefreshCw />
                Check for updates
              </Button>
            </Row>
          </Rows>
        </Section>
      </PageBody>
    </main>
  )
}

function updateText(u: UpdateState | null): string {
  switch (u?.status) {
    case 'dev':
      return 'development build, updates off'
    case 'checking':
      return 'checking…'
    case 'downloading':
      return `downloading ${u.available ?? ''} (${u.percent ?? 0}%)`
    case 'ready':
      return `${u.available} ready, restart to install`
    case 'error':
      return `couldn't check: ${u.error}`
    default:
      return 'up to date'
  }
}

// This device: its name (recorded with each workspace version it saves) and an API key, kept encrypted
// here for a built-in agent later (nothing uses it yet).
function DeviceSettings({ settings, onChange }: Props): JSX.Element {
  const [device, setDevice] = useState(settings?.device ?? '')
  const [key, setKey] = useState('')
  useEffect(() => setDevice(settings?.device ?? ''), [settings?.device])
  const saveDevice = async (): Promise<void> => {
    if (device.trim() && device !== settings?.device) onChange(await window.floodlight.saveSettings({ device: device.trim() }))
  }
  return (
    <>
      <Section title="This device" description="Its name goes with each workspace version saved here, so you can tell devices apart in a workspace's history and in a conflict.">
        <Rows>
          <Row label="Name">
            <Input className="w-72" value={device} onChange={(e) => setDevice(e.target.value)} onBlur={() => void saveDevice()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </Row>
        </Rows>
      </Section>
      <Section title="API key" description="For a built-in agent, later: it will map repos itself, with the same steps Claude follows now. Kept on this device only, encrypted. Nothing uses it yet.">
        <Rows>
          <Row label={settings?.apiKey ? 'A key is stored' : 'No key'} hint={settings?.apiKey ? 'Encrypted by the operating system; never shown again.' : undefined}>
            <Input className="w-56 font-mono" type="password" value={key} placeholder="sk-ant-…" onChange={(e) => setKey(e.target.value)} />
            <Button variant="outline" size="sm" disabled={!key.trim()} onClick={async () => (onChange(await window.floodlight.setApiKey(key.trim())), setKey(''))}>
              Save
            </Button>
            {settings?.apiKey && (
              <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={async () => onChange(await window.floodlight.setApiKey(null))}>
                Remove
              </Button>
            )}
          </Row>
        </Rows>
      </Section>
    </>
  )
}
