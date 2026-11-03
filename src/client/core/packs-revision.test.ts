import { describe, expect, it } from "vitest";
import type { Events } from "../../contracts/managers";
import { createEventBus } from "../../utilities/events";
import type { Connector } from "./connector";
import { packsRevision } from "./packs-revision";

function connector() {
  const bus = createEventBus<Events>();
  return { bus, connector: { on: bus.subscribe } as unknown as Connector };
}

describe("packsRevision", () => {
  it("counts the backend's pack changes, one count per connector", () => {
    const one = connector();
    const other = connector();
    const revision = packsRevision(one.connector);
    expect(revision.current()).toBe(0);
    one.bus.publish("packsChanged", { packs: [] });
    one.bus.publish("packsChanged", { packs: [] });
    expect(revision.current()).toBe(2);
    expect(packsRevision(one.connector)).toBe(revision);
    expect(packsRevision(other.connector).current()).toBe(0);
  });

  it("tells its listeners after the count moved, until they stop listening", () => {
    const { bus, connector: backend } = connector();
    const revision = packsRevision(backend);
    const heard: number[] = [];
    const stop = revision.subscribe(() => heard.push(revision.current()));
    bus.publish("packsChanged", { packs: [] });
    stop();
    bus.publish("packsChanged", { packs: [] });
    expect(heard).toEqual([1]);
  });
});
