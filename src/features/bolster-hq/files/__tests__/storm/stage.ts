import {
  type Apart,
  startApart,
} from "../../../../../../server/tests/apart.mjs";
import { type Browser, type Disk, openBrowser } from "./browser";
import { type Chance, chance, wait } from "./chance";
import { layWire } from "./wire";

export const PEOPLE = ["ana", "ben", "cleo"];

/** One person at their computer, who can close the browser and open it again. */
export interface Seat {
  tab: Browser;
  close: () => void;
  reopen: () => Promise<void>;
}
export type Stage = Awaited<ReturnType<typeof setStage>>;

/** An HQ of its own with three people, whose connections break and whose server dies. */
export async function setStage() {
  const hq: Apart = await startApart(PEOPLE);

  /** Straight to HQ, for the test itself. */
  const ask = async <T>(route: string, as = "ana", body?: unknown) => {
    const res = await fetch(`${hq.url}/api/v1/files${route}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${hq.tokens[as]}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const said = await res.json();
    if (!res.ok) throw new Error(`${route}: ${said.error}`);
    return said as T;
  };

  const sitDown = async (person: string, dice: Chance) => {
    const disk: Disk = new Map();
    const open = async () => {
      const wire = await layWire(hq.url, hq.tokens[person], dice.random);
      return openBrowser(person, wire, disk);
    };
    const seat: Seat = {
      tab: await open(),
      close() {
        seat.tab.wire.close();
        seat.tab.close();
      },
      async reopen() {
        seat.close();
        seat.tab = await open();
      },
    };
    return seat;
  };

  /** Connections break, and the server dies or is replaced, until `isOver`. */
  const weather = async (
    dice: Chance,
    tabs: () => Browser[],
    isOver: () => boolean,
  ) => {
    let deaths = 0;
    while (!isOver()) {
      await wait(100 + dice.below(500));
      const what = dice.random();
      if (what < 0.35) dice.from(tabs()).wire.cut();
      else if (what < 0.8) dice.from(tabs()).wire.mend();
      else if (what < 0.93) {
        await hq.kill();
        deaths += 1;
        await wait(dice.below(400));
        await hq.start();
      } else {
        await hq.stop();
        await wait(dice.below(200));
        await hq.start();
      }
    }
    for (const tab of tabs()) tab.wire.calm();
    return deaths;
  };

  return {
    hq,
    ask,
    /**
     * Three people work at the same time, in bad weather.
     *
     * @param work called again and again for each of them
     * @returns how often the server died
     */
    async storm(
      seed: number,
      seconds: number,
      begin: (
        seats: Seat[],
        dice: Chance,
      ) => Promise<{
        pause: number;
        work: (person: number) => unknown;
      }>,
    ) {
      const dice = chance(seed);
      const seats = await Promise.all(PEOPLE.map((p) => sitDown(p, dice)));
      const { pause, work } = await begin(seats, dice);
      const end = Date.now() + seconds * 1_000;
      const isOver = () => Date.now() > end;
      const all = seats.map(async (_, person) => {
        while (!isOver()) {
          await wait(5 + dice.below(pause));
          await work(person);
        }
      });
      const deaths = await weather(dice, () => seats.map((s) => s.tab), isOver);
      await Promise.all(all);
      return deaths;
    },
  };
}
