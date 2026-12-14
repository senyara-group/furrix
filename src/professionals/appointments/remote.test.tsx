import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRemote } from "./shared";

afterEach(cleanup);

it("une actualisation garde l'écran chargé ; un échec réseau ne l'efface pas", async () => {
  const load = vi.fn<() => Promise<string>>()
    .mockResolvedValueOnce("créneaux")
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce("créneaux à jour");
  const { result } = renderHook(() => useRemote(load, ["pro"]));
  await waitFor(() => expect(result.current.data).toBe("créneaux"));

  act(() => result.current.reload());
  // Pendant l'actualisation, les données restent : l'écran (et un lot en cours) ne se démonte pas.
  expect(result.current.data).toBe("créneaux");
  await waitFor(() => expect(result.current.error).not.toBe(""));
  expect(result.current.data).toBe("créneaux");

  act(() => result.current.reload());
  await waitFor(() => expect(result.current.data).toBe("créneaux à jour"));
  expect(result.current.error).toBe("");
});

it("un changement de compte repart de zéro, sans montrer les données du précédent", async () => {
  let owner = "a";
  const load = vi.fn(async () => "données de " + owner);
  const { result, rerender } = renderHook(() => useRemote(load, [owner]));
  await waitFor(() => expect(result.current.data).toBe("données de a"));
  owner = "b";
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toBe("données de b"));
});
