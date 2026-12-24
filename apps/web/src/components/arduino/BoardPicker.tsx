import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";
import {
  ARDUINO_BOARD_GROUPS,
  ARDUINO_BOARDS,
  type ArduinoBoard,
  type ArduinoBoardGroup,
  findBoards,
  MORE_ARDUINO_BOARDS,
} from "./arduinoBoards";

const ALL_BOARDS = [...ARDUINO_BOARDS, ...MORE_ARDUINO_BOARDS];
const GROUPS = Object.keys(ARDUINO_BOARD_GROUPS) as ReadonlyArray<ArduinoBoardGroup>;

/** The usual boards by family; typing searches every board the support packages know. */
export function BoardPicker({
  board,
  onPick,
}: {
  readonly board: ArduinoBoard;
  readonly onPick: (fqbn: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [query, setQuery] = useState("");
  const found = findBoards(query);
  return (
    <Combobox
      items={ALL_BOARDS}
      filteredItems={found}
      autoHighlight
      itemToStringLabel={(item: ArduinoBoard) => item.name}
      isItemEqualToValue={(a: ArduinoBoard, b: ArduinoBoard) => a.fqbn === b.fqbn}
      value={board}
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
      onValueChange={(item) => {
        if (item !== null) onPick(item.fqbn);
      }}
    >
      <ComboboxTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-48 min-w-0 justify-between"
            aria-label={gt("Board: {board}", { board: board.name })}
          />
        }
      >
        <span className="min-w-0 truncate">{board.name}</span>
        <ChevronDownIcon className="opacity-60" aria-hidden />
      </ComboboxTrigger>
      <ComboboxPopup align="end" className="w-80">
        <ComboboxSearchInput
          aria-label={gt("Search boards")}
          placeholder={gt("Search {count} boards, like N16R8 or Nano", {
            count: ALL_BOARDS.length,
          })}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>
          <T>No board by that name.</T>
        </ComboboxEmpty>
        <ComboboxList>
          {GROUPS.map((group) => {
            const boards = found.filter((item) => item.group === group);
            if (boards.length === 0) return null;
            const heading = `arduino-boards-${group}`;
            return (
              <div key={group} role="group" aria-labelledby={heading}>
                <p id={heading} className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
                  {m(ARDUINO_BOARD_GROUPS[group])}
                </p>
                {boards.map((item) => (
                  <ComboboxItem key={item.fqbn} value={item}>
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.fqbn === board.fqbn ? <CheckIcon className="ms-auto" /> : null}
                  </ComboboxItem>
                ))}
              </div>
            );
          })}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
