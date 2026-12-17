import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { setVenueTimezone, shiftIso, todayIso } from "@/lib/date";
import { readableDate } from "@/components/ui/date-words";
import { DayNav } from "./day-nav";
import { TimeField } from "./time-field";
import { everyMinutes } from "./time-field-options";

const WORDS = { today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday" };

describe("readableDate", () => {
  it("says today, tomorrow and yesterday in words, with the short date", () => {
    expect(readableDate(todayIso(), WORDS)).toMatch(/^Today · \w{3}, \w{3} \d{1,2}$/);
    expect(readableDate(shiftIso(todayIso(), 1), WORDS)).toMatch(/^Tomorrow · /);
    expect(readableDate(shiftIso(todayIso(), -1), WORDS)).toMatch(/^Yesterday · /);
  });

  it("gives another day its weekday, and the year when it is not this one", () => {
    expect(readableDate("2019-11-20", WORDS)).toBe("Wed, Nov 20, 2019");
    expect(readableDate("not a date", WORDS)).toBe("not a date");
  });
});

describe("DayNav", () => {
  it("shows the day as people say it and keeps a real date field underneath", async () => {
    const onChange = vi.fn();
    render(<DayNav date={todayIso()} onChange={onChange} />);
    expect(screen.getByText(/^Today · /)).toBeInTheDocument();
    expect(screen.getByLabelText("Date")).toHaveValue(todayIso());
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(onChange).toHaveBeenLastCalledWith(shiftIso(todayIso(), 1));
  });

  it("offers the way back to today from another day", async () => {
    const onChange = vi.fn();
    render(<DayNav date="2019-11-20" onChange={onChange} />);
    expect(screen.getByText("Wed, Nov 20, 2019")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(onChange).toHaveBeenLastCalledWith(todayIso());
  });
});

describe("DayNav in a venue of another time zone", () => {
  afterEach(() => {
    setVenueTimezone(undefined);
    vi.useRealTimers();
  });

  it("calls the venue's day today, whatever day the device is on", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Noon in UTC is already the 17th on Kiritimati (UTC+14) and still the 16th in Pago Pago (UTC-11).
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    const onChange = vi.fn();

    setVenueTimezone("Pacific/Kiritimati");
    const { unmount } = render(<DayNav date="2026-12-17" onChange={onChange} />);
    expect(screen.getByText(/^Today · /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
    unmount();

    setVenueTimezone("Pacific/Pago_Pago");
    render(<DayNav date="2026-12-17" onChange={onChange} />);
    expect(screen.getByText(/^Tomorrow · /)).toBeInTheDocument();
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "Today" }));
    expect(onChange).toHaveBeenLastCalledWith("2026-12-16");
  });
});

describe("TimeField as one list", () => {
  it("lists the times of each group, with a note after a time, and reports the chosen one", async () => {
    const onChange = vi.fn();
    render(
      <TimeField
        label="Time"
        value="20:30"
        onChange={onChange}
        options={[
          { label: "Lunch", times: [{ value: "13:00" }] },
          { label: "Dinner", times: [{ value: "20:30", note: "full" }, { value: "20:45" }] },
        ]}
      />,
    );
    const field = screen.getByRole("combobox", { name: "Time" });
    expect(field).toHaveValue("20:30");
    expect(screen.getByRole("group", { name: "Dinner" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "20:30 · full" })).toBeInTheDocument();
    await userEvent.selectOptions(field, "20:45");
    expect(onChange).toHaveBeenLastCalledWith("20:45");
  });

  it("keeps a time that is not in the list choosable, and steps through the day without options", () => {
    render(<TimeField label="Time" value="12:32" onChange={() => {}} step={30} />);
    expect(screen.getByRole("combobox", { name: "Time" })).toHaveValue("12:32");
    expect(screen.getAllByRole("option")).toHaveLength(49);
    expect(everyMinutes(15)[0].times).toHaveLength(96);
  });

  it("stays an hour and a minute when no list is asked for", () => {
    render(<TimeField label="Time" value="12:32" onChange={() => {}} />);
    expect(screen.getByRole("group", { name: "Time" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Time hour" })).toHaveValue("12");
  });
});

describe("DayNav of a restaurant", () => {
  afterEach(() => resetApiMocks());

  it("opens a calendar that marks the days with reservations of the month, and picks one", async () => {
    const api = mockApi({
      "GET /v1/venues/v1/reservations/search": {
        body: {
          reservations: [
            { id: "a", date: "2026-12-19", status: "booked", partySize: 2 },
            { id: "b", date: "2026-12-21", status: "cancelled", partySize: 2 },
          ],
        },
      },
    });
    const onChange = vi.fn();
    renderWithApp(<DayNav date="2026-12-17" onChange={onChange} venueId="v1" />);
    await userEvent.click(screen.getByRole("button", { name: "Date" }));
    expect(await screen.findByRole("button", { name: "Saturday, December 19, 2026, has reservations" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Monday, December 21, 2026" })).toBeInTheDocument();
    expect(api.calls("GET", "/v1/venues/v1/reservations/search")[0]?.path).toContain("dateStart=2026-12-01&dateEnd=2027-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Friday, December 18, 2026" }));
    expect(onChange).toHaveBeenCalledWith("2026-12-18");
    expect(screen.queryByRole("group", { name: "Pick a day" })).not.toBeInTheDocument();
  });
});
