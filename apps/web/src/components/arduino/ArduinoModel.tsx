import { type EnvironmentId, ModelSelection } from "@t3tools/contracts";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProviders } from "../../state/environments";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";

const StoredModel = Schema.NullOr(ModelSelection);
const TRIGGER = "h-8 min-w-0 max-w-56";

/** The model that writes Arduino code: the one chosen here before, else the first that can run. */
export function useArduinoModel(environmentId: EnvironmentId) {
  const [stored, setStored] = useLocalStorage("lunax:arduino:model", null, StoredModel);
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const entries = providerInstanceEntriesFor(providers, settings, null).filter(
    (entry) => entry.enabled && entry.isAvailable,
  );
  const first = entries.find((entry) => entry.models[0] !== undefined);
  const usable = entries.some((entry) => entry.instanceId === stored?.instanceId);
  const selection =
    stored !== null && usable
      ? stored
      : first?.models[0] === undefined
        ? null
        : createModelSelection(first.instanceId, first.models[0].slug);
  return { environmentId, selection, entries, settings, providers, choose: setStored };
}

export type ArduinoModel = ReturnType<typeof useArduinoModel>;

export function ArduinoModelPicker({ model }: { readonly model: ArduinoModel }) {
  const gt = useGT();
  const { selection, entries, choose } = model;
  if (selection === null) return null;
  const active = entries.find((entry) => entry.instanceId === selection.instanceId);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <ProviderModelPicker
        environmentId={model.environmentId}
        activeInstanceId={selection.instanceId}
        model={selection.model}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={getCustomModelOptionsByInstance(
          model.settings,
          model.providers,
          selection.instanceId,
          selection.model,
        )}
        isComposerOwned={false}
        triggerClassName={TRIGGER}
        triggerAriaLabel={gt("Model that writes the code")}
        onInstanceModelChange={(instanceId, slug) =>
          choose(pickModelSelection(selection, instanceId, slug))
        }
      />
      {active === undefined ? null : (
        <TraitsPicker
          provider={active.driverKind}
          models={active.models}
          model={selection.model}
          modelOptions={selection.options ?? []}
          allowPromptInjectedEffort={false}
          triggerClassName={TRIGGER}
          onModelOptionsChange={(options) =>
            choose(createModelSelection(selection.instanceId, selection.model, options))
          }
        />
      )}
    </div>
  );
}
