import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AppShell,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Sheet,
  Skeleton,
  Spinner,
  TextField,
  ThemeProvider,
  ToastProvider,
  useTheme,
  useToast,
} from "./index.js";
import { expectNoA11yViolations } from "./test/axe.js";

describe("Button and IconButton", () => {
  it("is keyboard operable and axe-clean", async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    const { container } = render(
      <>
        <Button onClick={onClick}>Save</Button>
        <Button variant="danger" disabled>
          Delete
        </Button>
        <IconButton label="Add item" icon={<Icon name="plus" />} />
      </>,
    );
    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("button", { name: "Add item" }),
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("does not fire while loading and exposes busy state", async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button loading onClick={onClick}>
        Sync
      </Button>,
    );
    const button = screen.getByRole("button", { name: /Sync/ });
    expect(button).toHaveAttribute("aria-busy", "true");
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("TextField and Checkbox", () => {
  it("associates label, hint and error, and is axe-clean", async () => {
    const { container } = render(
      <form>
        <TextField
          label="Email"
          hint="We never share it"
          error="Enter a valid email"
          required
        />
        <Checkbox label="Remember me" />
      </form>,
    );
    const input = screen.getByLabelText(/Email/);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(
      "We never share it Enter a valid email",
    );
    await expectNoA11yViolations(container);
  });

  it("toggles the checkbox with Space", async () => {
    const user = userEvent.setup();
    render(<Checkbox label="Milk" />);
    await user.tab();
    await user.keyboard(" ");
    expect(screen.getByRole("checkbox", { name: "Milk" })).toBeChecked();
  });
});

function DialogHarness({ sheet = false }: { sheet?: boolean }) {
  const [open, setOpen] = useState(false);
  const Comp = sheet ? Sheet : Dialog;
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Comp
        open={open}
        onClose={() => setOpen(false)}
        title="Rename list"
        footer={<Button onClick={() => setOpen(false)}>Done</Button>}
      >
        <TextField label="Name" />
      </Comp>
    </>
  );
}

describe.each([
  ["Dialog", false],
  ["Sheet", true],
])("%s", (_name, sheet) => {
  it("labels itself, focuses content, traps Tab, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    render(<DialogHarness sheet={sheet} />);
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Rename list" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await expectNoA11yViolations(dialog);

    // Tab cycles: Name -> Close... -> Done -> back to first element
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe("Toast", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  function Trigger() {
    const toast = useToast();
    return (
      <>
        <button
          onClick={() =>
            toast.show({ message: "Saved", tone: "success", duration: 1000 })
          }
        >
          ok
        </button>
        <button
          onClick={() =>
            toast.show({ message: "Failed", tone: "danger", duration: 0 })
          }
        >
          fail
        </button>
      </>
    );
  }

  it("announces via status/alert roles, auto-dismisses and can be dismissed", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await user.click(screen.getByText("ok"));
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    await user.click(screen.getByText("fail"));
    expect(screen.getByRole("alert")).toHaveTextContent("Failed");
    await expectNoA11yViolations(container);

    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Failed")).not.toBeInTheDocument();
  });
});

describe("feedback components", () => {
  it("renders spinner, skeleton, empty and error states accessibly", async () => {
    const { container } = render(
      <main>
        <Spinner label="Loading lists" />
        <Skeleton height="2rem" />
        <EmptyState
          title="No lists yet"
          description="Create your first list."
          action={<Button>Create list</Button>}
        />
        <ErrorState
          title="Could not load"
          description="Check your connection."
          icon={<Icon name="alert" />}
          action={<Button variant="secondary">Retry</Button>}
        />
      </main>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading lists");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
    expect(
      screen.getByRole("heading", { name: "No lists yet" }),
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

describe("AppShell", () => {
  it("has a skip link, one labelled nav landmark and marks the current page", async () => {
    const { container } = render(
      <AppShell
        brand="OpenTrolley"
        navItems={[
          {
            id: "lists",
            label: "Lists",
            href: "/lists",
            icon: <Icon name="list" />,
            current: true,
          },
          {
            id: "settings",
            label: "Settings",
            href: "/settings",
            icon: <Icon name="settings" />,
          },
        ]}
      >
        <h1>Lists</h1>
      </AppShell>,
    );
    expect(
      screen.getByRole("link", { name: "Skip to content" }),
    ).toHaveAttribute("href", "#ot-main");
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Lists" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Settings" })).not.toHaveAttribute(
      "aria-current",
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("supports custom link rendering", () => {
    render(
      <AppShell
        brand="x"
        navItems={[{ id: "a", label: "A", href: "/a" }]}
        renderLink={({ item, className, children }) => (
          <a data-custom href={item.href} className={className}>
            {children}
          </a>
        )}
      >
        content
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "A" })).toHaveAttribute(
      "data-custom",
    );
  });
});

describe("ThemeProvider", () => {
  type MqlListener = (e: MediaQueryListEvent) => void;
  let systemDark = false;
  let reduce = false;
  const listeners = new Set<MqlListener>();

  beforeEach(() => {
    systemDark = false;
    reduce = false;
    listeners.clear();
    window.matchMedia = ((query: string) => ({
      get matches() {
        return query.includes("prefers-color-scheme") ? systemDark : reduce;
      },
      media: query,
      addEventListener: (_: string, l: MqlListener) => listeners.add(l),
      removeEventListener: (_: string, l: MqlListener) => listeners.delete(l),
    })) as unknown as typeof window.matchMedia;
  });

  function Probe() {
    const { preference, resolved, setPreference, reducedMotion } = useTheme();
    return (
      <>
        <p data-testid="state">{`${preference}/${resolved}/${reducedMotion}`}</p>
        <button onClick={() => setPreference("dark")}>dark</button>
        <button onClick={() => setPreference("system")}>system</button>
      </>
    );
  }

  it("follows the system by default, supports explicit choice and persists it", async () => {
    const user = userEvent.setup();
    systemDark = true;
    const { unmount } = render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state")).toHaveTextContent("system/dark/false");
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");

    systemDark = false;
    act(() =>
      listeners.forEach((l) => l({ matches: false } as MediaQueryListEvent)),
    );
    expect(screen.getByTestId("state")).toHaveTextContent("system/light/false");

    await user.click(screen.getByText("dark"));
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(window.localStorage.getItem("opentrolley.theme")).toBe("dark");
    unmount();

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state")).toHaveTextContent("dark/dark/false");
  });

  it("exposes reduced-motion preference on the root", () => {
    reduce = true;
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("state")).toHaveTextContent("/true");
    expect(document.documentElement).toHaveAttribute(
      "data-reduced-motion",
      "true",
    );
  });
});
