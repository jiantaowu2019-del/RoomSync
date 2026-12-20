import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { useAutoRefresh } from "./useAutoRefresh";
export function useResource<T>(path: string | null, onLogout: () => void, paused = false, refreshKey = "") {
    const scope = path ? path + "|" + refreshKey : null;
    const [state, setState] = useState<{
        path: string | null;
        data: T | null;
        error: string;
        loading: boolean;
    }>({ path: scope, data: null, error: "", loading: Boolean(path) });
    const active = useRef(scope);
    active.current = scope;
    const controller = useRef<AbortController | null>(null);
    const cancel = useCallback(() => { controller.current?.abort(); controller.current = null; }, []);
    const load = useCallback(async (signal?: AbortSignal) => {
        if (!path)
            return null;
        cancel();
        const request = new AbortController();
        controller.current = request;
        signal?.addEventListener("abort", () => request.abort(), { once: true });
        try {
            const data = await api<T>(path, { signal: request.signal });
            if (!request.signal.aborted && active.current === scope)
                setState({ path: scope, data, error: "", loading: false });
            return data;
        }
        catch (error) {
            if (request.signal.aborted)
                return null;
            if (error instanceof ApiError && error.status === 401)
                onLogout();
            if (active.current === scope)
                setState(previous => ({ path: scope,
                    data: error instanceof ApiError && [401, 403, 404].includes(error.status) ? null : previous.path === scope ? previous.data : null,
                    error: error instanceof Error ? error.message : "Unable to read this view.", loading: false }));
            throw error;
        }
    }, [path, scope, onLogout, cancel]);
    useEffect(() => {
        cancel();
        setState({ path: scope, data: null, error: "", loading: Boolean(path) });
        const initial = new AbortController();
        void load(initial.signal).catch(() => { });
        return () => { initial.abort(); cancel(); };
    }, [load, scope, cancel]);
    const poll = useCallback(async (signal: AbortSignal) => { await load(signal); }, [load]);
    const stopPoll = useAutoRefresh(poll, Boolean(path) && !paused && !state.loading);
    return { data: state.path === scope ? state.data : null, error: state.path === scope ? state.error : "", loading: Boolean(path) && (state.path !== scope || state.loading),
        load, cancel: () => { cancel(); stopPoll(); } };
}
