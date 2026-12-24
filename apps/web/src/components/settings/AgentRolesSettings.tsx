import {
  AGENT_ROLE_INSTRUCTIONS_MAX_LENGTH,
  AGENT_ROLE_MISSION_MAX_LENGTH,
  AGENT_ROLE_NAME_MAX_LENGTH,
  AgentRoleIcon,
  AgentRoleTone,
  AuthSettingsWriteScope,
  MAX_AGENT_ROLES,
  type AgentRoleSetting,
  type EnvironmentId,
  type ModelSelection,
} from "@t3tools/contracts";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  agentRoleMission,
  agentRoleName,
  newRolePrompt,
  teamTaskPrompt,
} from "@t3tools/client-runtime/state/agent-roles";
import {
  agentRoleSettingsWith,
  BUILT_IN_AGENT_ROLES,
  newAgentRoleId,
  resolveAgentRoles,
  type AgentRole,
} from "@t3tools/shared/agentRoles";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, PlusIcon, UserPlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironmentProviders, type EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { AGENT_ROLE_ICONS, AGENT_ROLE_TONES, AgentRoleTile } from "../AgentRoleBadge";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingsPageContainer,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const NEW_ROLE: Omit<AgentRole, "id"> = {
  builtIn: false,
  enabled: true,
  name: "",
  icon: "bot",
  tone: "slate",
  mission: "",
  instructions: "",
  modelSelection: null,
};

export function AgentRolesSettings() {
  const setting = useSearchableSetting();
  const { scope, environment } = useSettingsScope();
  return (
    <SettingsPageContainer>
      {environment?.connection.phase === "connected" && environment.serverConfig !== null ? (
        <EnvironmentAgentRoles
          key={environment.environmentId}
          environment={environment}
          projectScoped={scope.kind === "project" || scope.kind === "checkout"}
        />
      ) : (
        <SettingsSection {...setting("agent-roles")}>
          <p className="px-4 py-3 text-sm text-muted-foreground">
            <T>Connect an environment to set up its sub-agent roles.</T>
          </p>
        </SettingsSection>
      )}
    </SettingsPageContainer>
  );
}

function EnvironmentAgentRoles({
  environment,
  projectScoped,
}: {
  readonly environment: EnvironmentPresentation;
  readonly projectScoped: boolean;
}) {
  const { environmentId } = environment;
  const setting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const canEdit = useEnvironmentScope(environmentId, AuthSettingsWriteScope) && !projectScoped;
  const saved = useEnvironmentSettings(environmentId, (settings) => settings.agentRoles);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const [editing, setEditing] = useState<AgentRole | Omit<AgentRole, "id"> | null>(null);
  const roles = resolveAgentRoles(saved);
  const save = (agentRoles: ReadonlyArray<AgentRoleSetting>) => updateSettings({ agentRoles });
  const modelNames = new Map(
    (useEnvironmentProviders().get(environmentId) ?? []).flatMap((provider) =>
      provider.models.map((model) => [`${provider.instanceId}:${model.slug}`, model.name] as const),
    ),
  );
  const modelName = (selection: ModelSelection | null) =>
    selection === null
      ? gt("Main agent's model")
      : (modelNames.get(`${selection.instanceId}:${selection.model}`) ?? selection.model);

  return (
    <>
      <SettingsSection
        {...setting("agent-roles")}
        variant="plain"
        headerAction={
          canEdit ? (
            <Button
              size="xs"
              variant="outline"
              disabled={saved.length >= MAX_AGENT_ROLES}
              onClick={() => setEditing(NEW_ROLE)}
            >
              <PlusIcon className="size-3" aria-hidden />
              <T>New role</T>
            </Button>
          ) : null
        }
      >
        <TeamIntro
          environmentId={environmentId}
          roles={roles.filter((role) => role.enabled)}
          canAddRole={canEdit && saved.length < MAX_AGENT_ROLES}
        />
        {projectScoped ? (
          <p className="px-4 pt-2 text-xs text-muted-foreground">
            <T>Environment-wide setting. Select an environment to change it.</T>
          </p>
        ) : null}
        <ul className="grid gap-2 pt-2 sm:grid-cols-2">
          {roles.map((role) => (
            <li
              key={role.id}
              className={cn(
                "relative flex min-w-0 gap-3 rounded-xl border border-border/60 bg-card/40 p-3.5 transition-colors has-[button[data-role-card]:hover]:border-border has-[button[data-role-card]:hover]:bg-accent/30",
              )}
            >
              <span className={cn("transition-opacity", !role.enabled && "opacity-40")}>
                <AgentRoleTile role={role} />
              </span>
              <div
                className={cn(
                  "flex min-w-0 flex-1 flex-col gap-1 transition-opacity",
                  !role.enabled && "opacity-60",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 pe-10">
                  <button
                    type="button"
                    data-role-card={role.id}
                    disabled={!canEdit}
                    onClick={() => setEditing(role)}
                    aria-label={gt("Edit {role}", { role: agentRoleName(role, m) })}
                    className="truncate text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset enabled:cursor-pointer"
                  >
                    {agentRoleName(role, m)}
                  </button>
                  {!role.builtIn ? (
                    <Badge size="sm" variant="outline">
                      <T context="sub-agent role the user made">Yours</T>
                    </Badge>
                  ) : null}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {agentRoleMission(role, m)}
                </span>
                <span className="mt-auto truncate pt-1 text-2xs text-muted-foreground/80">
                  {modelName(role.modelSelection)}
                </span>
              </div>
              <span className="absolute end-3 top-3">
                <Switch
                  checked={role.enabled}
                  disabled={!canEdit}
                  onCheckedChange={(enabled) =>
                    save(agentRoleSettingsWith(saved, { ...role, enabled: Boolean(enabled) }))
                  }
                  aria-label={gt("Use {role}", { role: agentRoleName(role, m) })}
                />
              </span>
            </li>
          ))}
        </ul>
      </SettingsSection>
      {editing !== null ? (
        <AgentRoleDialog
          environment={environment}
          role={editing}
          takenIds={saved.map((entry) => entry.id)}
          onClose={() => setEditing(null)}
          onSave={(role) => {
            save(agentRoleSettingsWith(saved, role));
            setEditing(null);
          }}
          onDelete={(id) => {
            save(saved.filter((entry) => entry.id !== id));
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

/** Who is on the team, and the way to put them to work. */
function TeamIntro({
  environmentId,
  roles,
  canAddRole,
}: {
  readonly environmentId: EnvironmentId;
  readonly roles: ReadonlyArray<AgentRole>;
  readonly canAddRole: boolean;
}) {
  const m = useMessages();
  const openNewThread = useNewThreadHandler();
  const project = useProjects().find((candidate) => candidate.environmentId === environmentId);
  const startThread = (prompt: string) => {
    if (project !== undefined) {
      void openNewThread(scopeProjectRef(environmentId, project.id), { prompt });
    }
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1.5">
        {roles.length > 0 ? (
          <span className="flex -space-x-1" aria-hidden>
            {roles.slice(0, 8).map((role) => (
              <span key={role.id} className="rounded-md bg-background ring-2 ring-background">
                <AgentRoleTile role={role} size="sm" />
              </span>
            ))}
          </span>
        ) : null}
        <p className="text-sm text-foreground">
          <T>
            Your main agent hands parts of a big job to these. Each one gets its own instructions
            and, if you like, its own model.
          </T>
        </p>
        <p className="text-xs text-muted-foreground">
          <T>
            Type <Var>{<code className="font-mono text-foreground">/team</code>}</Var> in a chat to
            split the next task between them.
          </T>
        </p>
      </div>
      {project !== undefined ? (
        <div className="flex shrink-0 flex-wrap gap-2 sm:flex-col">
          <Button
            size="sm"
            disabled={roles.length === 0}
            onClick={() => startThread(teamTaskPrompt(m))}
          >
            <UsersIcon aria-hidden />
            <T>Start a team task</T>
          </Button>
          {canAddRole ? (
            <Button size="sm" variant="outline" onClick={() => startThread(newRolePrompt(m))}>
              <UserPlusIcon aria-hidden />
              <T>Ask Lunax for a role</T>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Mounted per open, so each open starts from the saved role. */
function AgentRoleDialog({
  environment,
  role,
  takenIds,
  onClose,
  onSave,
  onDelete,
}: {
  readonly environment: EnvironmentPresentation;
  readonly role: AgentRole | Omit<AgentRole, "id">;
  readonly takenIds: ReadonlyArray<string>;
  readonly onClose: () => void;
  readonly onSave: (role: AgentRole) => void;
  readonly onDelete: (id: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = "id" in role ? role.id : null;
  const original = BUILT_IN_AGENT_ROLES.find((candidate) => candidate.id === id);
  // Built-in texts are edited in the reader's language and saved only once changed.
  const shown = {
    name: id === null ? "" : agentRoleName({ id, name: role.name }, m),
    mission: id === null ? "" : agentRoleMission({ id, mission: role.mission }, m),
  };
  const [draft, setDraft] = useState({ ...role, ...shown });
  const [submitted, setSubmitted] = useState(false);
  const update = (patch: Partial<typeof draft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const nameMissing = draft.name.trim() === "";
  const instructionsMissing = draft.instructions.trim() === "";
  const submit = () => {
    setSubmitted(true);
    if (nameMissing || instructionsMissing) return;
    const name = draft.name.trim();
    const mission = draft.mission.trim();
    onSave({
      ...draft,
      id: id ?? newAgentRoleId(name, takenIds),
      name: name === shown.name && id !== null ? role.name : name,
      mission: mission === shown.mission && id !== null ? role.mission : mission,
      instructions: draft.instructions.trim(),
    });
  };
  const restored = original && { ...role, ...original, modelSelection: null };
  const differs =
    restored !== undefined &&
    (role.name !== restored.name ||
      role.icon !== restored.icon ||
      role.tone !== restored.tone ||
      role.mission !== restored.mission ||
      role.instructions !== restored.instructions ||
      role.modelSelection !== null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {id === null ? gt("New role") : gt("Edit {role}", { role: shown.name })}
          </DialogTitle>
          <DialogDescription>
            <T>Changes apply to the next task given to this role.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id="agent-role-form"
            className="grid gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="flex items-end gap-3">
              <AgentRoleTile role={draft} />
              <div className="grid flex-1 gap-1.5">
                <Label htmlFor="agent-role-name">
                  <T>Name</T>
                </Label>
                <Input
                  id="agent-role-name"
                  value={draft.name}
                  placeholder={gt("Security auditor")}
                  maxLength={AGENT_ROLE_NAME_MAX_LENGTH}
                  aria-invalid={submitted && nameMissing}
                  onChange={(event) => update({ name: event.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-2.5">
              <LookPicker
                label={gt("Icon")}
                options={AgentRoleIcon.literals}
                value={draft.icon}
                onChange={(icon) => update({ icon })}
                render={(icon) => {
                  const Icon = AGENT_ROLE_ICONS[icon];
                  return (
                    <span className="grid size-full place-items-center rounded-md bg-muted/60 text-foreground">
                      <Icon className="size-3.5" aria-hidden />
                    </span>
                  );
                }}
              />
              <LookPicker
                label={gt("Color")}
                options={AgentRoleTone.literals}
                value={draft.tone}
                onChange={(tone) => update({ tone })}
                render={(tone, selected) => (
                  <span
                    className={cn(
                      "grid size-full place-items-center rounded-md",
                      AGENT_ROLE_TONES[tone],
                    )}
                  >
                    {selected ? (
                      <CheckIcon className="size-3.5" aria-hidden />
                    ) : (
                      <span className="size-2 rounded-full bg-current" />
                    )}
                  </span>
                )}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="agent-role-mission">
                <T>When to use it</T>
              </Label>
              <Input
                id="agent-role-mission"
                value={draft.mission}
                placeholder={gt("Checks every change for security holes.")}
                maxLength={AGENT_ROLE_MISSION_MAX_LENGTH}
                onChange={(event) => update({ mission: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                <T>The main agent reads this line to pick a role.</T>
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="agent-role-instructions">
                <T>Instructions</T>
              </Label>
              <Textarea
                id="agent-role-instructions"
                className="max-h-72 overflow-y-auto"
                rows={8}
                value={draft.instructions}
                placeholder={gt(
                  "How it should work, what it must not do, and what its report should contain.",
                )}
                maxLength={AGENT_ROLE_INSTRUCTIONS_MAX_LENGTH}
                aria-invalid={submitted && instructionsMissing}
                onChange={(event) => update({ instructions: event.target.value })}
              />
            </div>
            {submitted && (nameMissing || instructionsMissing) ? (
              <p role="alert" className="text-xs text-destructive">
                {nameMissing ? gt("Give the role a name.") : gt("Write what the role should do.")}
              </p>
            ) : null}
            <RoleModel
              environment={environment}
              selection={draft.modelSelection}
              onChange={(modelSelection) => update({ modelSelection })}
            />
          </form>
        </DialogPanel>
        <DialogFooter>
          {id !== null && !role.builtIn ? (
            <Button
              variant="destructive-outline"
              className="sm:me-auto"
              onClick={() => onDelete(id)}
            >
              <T>Delete role</T>
            </Button>
          ) : differs && id !== null ? (
            <Button
              variant="ghost"
              className="sm:me-auto"
              onClick={() => onSave({ ...restored, id })}
            >
              <T>Reset to original</T>
            </Button>
          ) : null}
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button type="submit" form="agent-role-form">
            {id === null ? gt("Add role") : gt("Save changes")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function LookPicker<Value extends string>({
  label,
  options,
  value,
  onChange,
  render,
}: {
  readonly label: string;
  readonly options: ReadonlyArray<Value>;
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly render: (value: Value, selected: boolean) => React.ReactNode;
}) {
  return (
    <fieldset className="flex items-center gap-3">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="w-12 shrink-0 text-xs text-muted-foreground">
        {label}
      </span>
      <span className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label
            key={option}
            className="relative size-7 cursor-pointer rounded-md after:pointer-events-none after:absolute after:inset-0 after:rounded-md has-checked:after:ring-2 has-checked:after:ring-ring has-checked:after:ring-inset has-focus-visible:after:ring-2 has-focus-visible:after:ring-foreground has-focus-visible:after:ring-inset"
          >
            <input
              type="radio"
              name={`agent-role-${label}`}
              value={option}
              checked={option === value}
              onChange={() => onChange(option)}
              aria-label={option}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
            {render(option, option === value)}
          </label>
        ))}
      </span>
    </fieldset>
  );
}

function RoleModel({
  environment,
  selection,
  onChange,
}: {
  readonly environment: EnvironmentPresentation;
  readonly selection: ModelSelection | null;
  readonly onChange: (selection: ModelSelection | null) => void;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const entries = providerInstanceEntriesFor(providers, settings, null).filter(
    (entry) => (entry.enabled && entry.isAvailable) || entry.instanceId === selection?.instanceId,
  );
  const first = entries.find((entry) => entry.enabled && entry.isAvailable && entry.models[0]);
  const active = entries.find((entry) => entry.instanceId === selection?.instanceId);
  return (
    <div className="grid gap-2 rounded-lg border border-border/60 p-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="agent-role-model">
            <T>Its own model</T>
          </Label>
          <p className="text-xs text-muted-foreground">
            <T>Off, it runs on the main agent's model.</T>
          </p>
        </div>
        <Switch
          id="agent-role-model"
          checked={selection !== null}
          disabled={selection === null && first === undefined}
          onCheckedChange={(on) =>
            onChange(
              on && first?.models[0]
                ? createModelSelection(first.instanceId, first.models[0].slug)
                : null,
            )
          }
        />
      </div>
      {selection !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          <ProviderModelPicker
            environmentId={environmentId}
            activeInstanceId={selection.instanceId}
            model={selection.model}
            lockedProvider={null}
            instanceEntries={entries}
            modelOptionsByInstance={getCustomModelOptionsByInstance(
              settings,
              providers,
              selection.instanceId,
              selection.model,
            )}
            isComposerOwned={false}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            triggerAriaLabel={gt("Role model")}
            onInstanceModelChange={(instanceId, model) =>
              onChange(pickModelSelection(selection, instanceId, model))
            }
          />
          {active !== undefined ? (
            <TraitsPicker
              provider={active.driverKind}
              models={active.models}
              model={selection.model}
              modelOptions={selection.options ?? []}
              allowPromptInjectedEffort={false}
              triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
              onModelOptionsChange={(options) =>
                onChange(createModelSelection(selection.instanceId, selection.model, options))
              }
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
