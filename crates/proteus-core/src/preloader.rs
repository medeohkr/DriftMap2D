//! preloader.rs caches background tiles and shares in-flight downloads with demand reads

use crate::{BoxFuture, FetchError, TileFetcher};
use futures_util::{
    future::{AbortHandle, Abortable, LocalBoxFuture, Shared},
    FutureExt,
};
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
};

type Spawn = fn(BoxFuture<'static, ()>);
type Pending = Shared<LocalBoxFuture<'static, Result<Rc<Vec<u8>>, Rc<FetchError>>>>;
const MAX_BACKGROUND: usize = 4;
const METADATA_TTL_MS: f64 = 300_000.0;
const MAX_CACHE_BYTES: usize = 64 * 1024 * 1024;

struct PendingEntry {
    future: Pending,
    abort: AbortHandle,
    id: u64,
    demands: usize,
}

struct Demand {
    state: std::rc::Weak<RefCell<State>>,
    url: String,
    id: u64,
}

impl Drop for Demand {
    fn drop(&mut self) {
        let Some(state) = self.state.upgrade() else {
            return;
        };
        let mut state = state.borrow_mut();
        if let Some(entry) = state
            .pending
            .get_mut(&self.url)
            .filter(|entry| entry.id == self.id)
        {
            entry.demands -= 1;
        }
        state.cancel_unwanted();
    }
}

struct Entry {
    bytes: Rc<Vec<u8>>,
    loaded_ms: f64,
}

#[derive(Default)]
struct State {
    ready: HashMap<String, Entry>,
    pending: HashMap<String, PendingEntry>,
    wanted: HashSet<String>,
    failed: HashSet<String>,
    workers: usize,
    revision: u64,
    next_request: u64,
}

impl State {
    fn plan(&mut self, urls: Vec<String>) {
        self.revision = self.revision.wrapping_add(1);
        let wanted: HashSet<_> = urls.into_iter().collect();
        if wanted != self.wanted {
            self.failed.clear();
        }
        self.wanted = wanted;
        self.cancel_unwanted();
    }

    fn cancel_unwanted(&mut self) {
        self.pending.retain(|url, entry| {
            if entry.demands == 0 && !self.wanted.contains(url) {
                entry.abort.abort();
                false
            } else {
                true
            }
        });
    }

    fn complete(
        &mut self,
        url: String,
        id: u64,
        result: &Result<Rc<Vec<u8>>, Rc<FetchError>>,
        loaded_ms: f64,
    ) {
        // An aborted download must never remove or overwrite its replacement.
        let Some(entry) = self.pending.get(&url).filter(|entry| entry.id == id) else {
            return;
        };
        let demanded = entry.demands > 0;
        self.pending.remove(&url);
        match result {
            Ok(bytes)
                if demanded || self.wanted.contains(&url) || url.ends_with("/manifest.json") =>
            {
                self.failed.remove(&url);
                self.ready.insert(
                    url,
                    Entry {
                        bytes: bytes.clone(),
                        loaded_ms,
                    },
                );
                while self
                    .ready
                    .values()
                    .map(|entry| entry.bytes.len())
                    .sum::<usize>()
                    > MAX_CACHE_BYTES
                {
                    let oldest = self
                        .ready
                        .iter()
                        .min_by(|a, b| a.1.loaded_ms.total_cmp(&b.1.loaded_ms))
                        .map(|(url, _)| url.clone())
                        .unwrap();
                    self.ready.remove(&oldest);
                }
            }
            Err(error)
                if !matches!(&**error, FetchError::Cancelled) && self.wanted.contains(&url) =>
            {
                self.failed.insert(url);
            }
            _ => {}
        }
    }
}

/// shared byte cache with up to four background downloads on a local executor
///
/// supply a raw transport and a nonblocking task spawner for the host runtime
#[derive(Clone)]
pub struct Preloader<F> {
    state: Rc<RefCell<State>>,
    fetcher: F,
    spawn: Spawn,
    now_ms: fn() -> f64,
}

impl<F: TileFetcher + Clone + 'static> Preloader<F> {
    /// transport, task spawning, and clock are supplied by the binding crate
    pub fn new(fetcher: F, spawn: Spawn, now_ms: fn() -> f64) -> Self {
        Self {
            state: Rc::new(RefCell::new(State::default())),
            fetcher,
            spawn,
            now_ms,
        }
    }

    /// issue a revision before awaiting metadata so stale plans cannot win
    pub fn begin_plan(&self) -> u64 {
        let mut state = self.state.borrow_mut();
        state.revision = state.revision.wrapping_add(1);
        state.revision
    }

    pub fn finish_plan(&self, revision: u64, urls: Vec<String>) {
        if revision == self.state.borrow().revision {
            self.plan(urls);
        }
    }

    /// Cancel run-owned demand and background requests, retaining completed cache entries.
    pub fn cancel_all(&self) {
        let mut state = self.state.borrow_mut();
        state.revision = state.revision.wrapping_add(1);
        state.wanted.clear();
        state.failed.clear();
        for (_, entry) in state.pending.drain() {
            entry.abort.abort();
        }
    }

    /// Stop an obsolete preload plan without interrupting current demand readers.
    pub fn cancel_background(&self) {
        self.state.borrow_mut().plan(Vec::new());
    }

    pub fn cached(&self, url: &str) -> Option<Rc<Vec<u8>>> {
        let mut state = self.state.borrow_mut();
        if url.ends_with("/manifest.json")
            && state
                .ready
                .get(url)
                .is_some_and(|entry| (self.now_ms)() - entry.loaded_ms > METADATA_TTL_MS)
        {
            state.ready.remove(url);
        }
        state.ready.get(url).map(|entry| entry.bytes.clone())
    }

    fn request(&self, url: &str) -> Pending {
        if let Some(bytes) = self.cached(url) {
            return futures_util::future::ready(Ok(bytes))
                .boxed_local()
                .shared();
        }
        if let Some(pending) = self.state.borrow().pending.get(url) {
            return pending.future.clone();
        }
        let id = {
            let mut state = self.state.borrow_mut();
            state.next_request = state.next_request.wrapping_add(1);
            state.next_request
        };
        let (abort, registration) = AbortHandle::new_pair();
        let key = url.to_owned();
        let weak = Rc::downgrade(&self.state);
        let fetcher = self.fetcher.clone();
        let now_ms = self.now_ms;
        let pending = async move {
            let result = Abortable::new(fetcher.fetch_bytes(&key), registration)
                .await
                .unwrap_or(Err(FetchError::Cancelled))
                .map(Rc::new)
                .map_err(Rc::new);
            if let Some(state) = weak.upgrade() {
                state.borrow_mut().complete(key, id, &result, now_ms());
            }
            result
        }
        .boxed_local()
        .shared();
        self.state.borrow_mut().pending.insert(
            url.to_owned(),
            PendingEntry {
                future: pending.clone(),
                abort,
                id,
                demands: 0,
            },
        );
        pending
    }

    fn pump(&self) {
        loop {
            let next = {
                let state = self.state.borrow();
                if state.workers >= MAX_BACKGROUND {
                    return;
                }
                state
                    .wanted
                    .iter()
                    .find(|url| {
                        !state.ready.contains_key(*url)
                            && !state.pending.contains_key(*url)
                            && !state.failed.contains(*url)
                    })
                    .cloned()
            };
            let Some(url) = next else {
                return;
            };
            let pending = self.request(&url);
            self.state.borrow_mut().workers += 1;
            let loader = self.clone();
            (self.spawn)(Box::pin(async move {
                if let Err(error) = pending.await {
                    if !matches!(&*error, FetchError::Cancelled) {
                        log::warn!("forcing preload failed {url}: {error}");
                    }
                }
                loader.state.borrow_mut().workers -= 1;
                loader.pump();
            }));
        }
    }

    fn plan(&self, urls: Vec<String>) {
        self.state.borrow_mut().plan(urls);
        self.pump();
    }
}

impl<F: TileFetcher + Clone + 'static> TileFetcher for Preloader<F> {
    fn fetch_bytes<'a>(&'a self, url: &'a str) -> BoxFuture<'a, Result<Vec<u8>, FetchError>> {
        let pending = self.request(url);
        let demand = self.state.borrow_mut().pending.get_mut(url).map(|entry| {
            entry.demands += 1;
            Demand {
                state: Rc::downgrade(&self.state),
                url: url.to_owned(),
                id: entry.id,
            }
        });
        Box::pin(async move {
            let _demand = demand;
            pending
                .await
                .map(|bytes| (*bytes).clone())
                .map_err(|error| match &*error {
                    FetchError::Cancelled => FetchError::Cancelled,
                    FetchError::Network(message) => FetchError::Network(message.clone()),
                    FetchError::Http(code) => FetchError::Http(*code),
                })
        })
    }

    fn preloaded(&self, url: &str) -> Option<Vec<u8>> {
        self.cached(url).map(|bytes| (*bytes).clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[derive(Clone)]
    struct Mock(fn(String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>>);
    impl TileFetcher for Mock {
        fn fetch_bytes<'a>(&'a self, url: &'a str) -> BoxFuture<'a, Result<Vec<u8>, FetchError>> {
            (self.0)(url.to_owned())
        }
    }
    fn spawn(task: BoxFuture<'static, ()>) {
        tokio::task::spawn_local(task);
    }
    fn now_ms() -> f64 {
        1_000_000.0
    }
    fn loader(
        download: fn(String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>>,
    ) -> Preloader<Mock> {
        Preloader::new(Mock(download), spawn, now_ms)
    }

    thread_local! { static REQUESTS: Cell<usize> = const { Cell::new(0) }; }

    #[test]
    fn older_marker_or_simulation_plans_cannot_replace_a_newer_plan() {
        let loader = loader(mock);
        let stale = loader.begin_plan();
        let current = loader.begin_plan();
        loader.finish_plan(current, Vec::new());
        loader.finish_plan(stale, vec!["stale tile".into()]);
        assert!(loader.state.borrow().wanted.is_empty());
    }
    fn mock(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
        async {
            REQUESTS.with(|count| count.set(count.get() + 1));
            tokio::task::yield_now().await;
            Ok(vec![1, 2, 3])
        }
        .boxed_local()
    }

    #[tokio::test]
    async fn demand_and_prefetch_share_one_request_and_cache_the_result() {
        REQUESTS.with(|count| count.set(0));
        let loader = loader(mock);
        loader.state.borrow_mut().plan(vec!["tile".into()]);
        let prefetch = loader.request("tile");
        let demand = loader.request("tile");
        let (a, b) = tokio::join!(prefetch, demand);
        assert!(Rc::ptr_eq(&a.unwrap(), &b.unwrap()));
        assert_eq!(REQUESTS.with(Cell::get), 1);
        assert!(loader.state.borrow().pending.is_empty());
        assert_eq!(*loader.request("tile").await.unwrap(), [1, 2, 3]);
        assert_eq!(REQUESTS.with(Cell::get), 1);
    }

    #[tokio::test]
    async fn moving_a_marker_only_aborts_downloads_without_remaining_consumers() {
        let loader = loader(mock);
        let old_marker = loader.fetch_bytes("shared");
        let current_marker = loader.fetch_bytes("shared");
        loader.cancel_background();
        drop(old_marker);
        assert!(!loader.state.borrow().pending["shared"].abort.is_aborted());
        assert_eq!(current_marker.await.unwrap(), [1, 2, 3]);
        let obsolete = loader.fetch_bytes("obsolete");
        drop(obsolete);
        assert!(!loader.state.borrow().pending.contains_key("obsolete"));
    }

    #[tokio::test]
    async fn reset_cancels_demand_and_stale_completion_cannot_remove_the_new_request() {
        fn never(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
            std::future::pending().boxed_local()
        }
        let loader = loader(never);
        let old = loader.fetch_bytes("tile");
        loader.cancel_all();
        let new = loader.fetch_bytes("tile");
        assert!(matches!(old.await.unwrap_err(), FetchError::Cancelled));
        assert!(loader.state.borrow().pending.contains_key("tile"));
        drop(new);
        assert!(loader.state.borrow().pending.is_empty());
    }

    #[tokio::test]
    async fn reset_keeps_completed_demand_tiles_for_the_next_run() {
        REQUESTS.with(|count| count.set(0));
        let loader = loader(mock);
        assert_eq!(loader.fetch_bytes("landmask").await.unwrap(), [1, 2, 3]);
        loader.cancel_all();
        assert_eq!(loader.fetch_bytes("landmask").await.unwrap(), [1, 2, 3]);
        assert_eq!(REQUESTS.with(Cell::get), 1);
    }

    #[tokio::test]
    async fn cancellation_drops_the_underlying_transport_future() {
        thread_local! { static DROPPED: Cell<bool> = const { Cell::new(false) }; }
        struct Transport;
        impl Drop for Transport {
            fn drop(&mut self) {
                DROPPED.with(|flag| flag.set(true));
            }
        }
        fn never(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
            async {
                let _transport = Transport;
                std::future::pending().await
            }
            .boxed_local()
        }
        DROPPED.with(|flag| flag.set(false));
        let loader = loader(never);
        let mut request = loader.fetch_bytes("tile");
        std::future::poll_fn(|cx| {
            assert!(request.as_mut().poll(cx).is_pending());
            std::task::Poll::Ready(())
        })
        .await;
        loader.cancel_all();
        assert!(matches!(request.await.unwrap_err(), FetchError::Cancelled));
        assert!(DROPPED.with(Cell::get));
    }

    #[tokio::test]
    async fn stale_completions_do_not_repopulate_the_cache() {
        let loader = loader(mock);
        loader.state.borrow_mut().plan(vec!["old".into()]);
        let pending = loader.request("old");
        loader.state.borrow_mut().plan(vec!["new".into()]);
        assert!(matches!(
            &*pending.await.unwrap_err(),
            FetchError::Cancelled
        ));
        assert!(loader.cached("old").is_none());
        assert!(loader.state.borrow().pending.is_empty());
    }

    #[tokio::test]
    async fn failed_prefetches_can_be_retried_on_demand() {
        fn fail_once(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
            async {
                REQUESTS.with(|count| {
                    let n = count.replace(count.get() + 1);
                    if n == 0 {
                        Err(FetchError::Http(503))
                    } else {
                        Ok(vec![4])
                    }
                })
            }
            .boxed_local()
        }
        REQUESTS.with(|count| count.set(0));
        let loader = loader(fail_once);
        loader.state.borrow_mut().plan(vec!["tile".into()]);
        assert!(loader.request("tile").await.is_err());
        assert!(loader.state.borrow().failed.contains("tile"));
        assert_eq!(*loader.request("tile").await.unwrap(), [4]);
        assert!(!loader.state.borrow().failed.contains("tile"));
    }

    #[test]
    fn changing_plans_keeps_completed_tiles_and_metadata_expires() {
        let loader = loader(mock);
        let bytes = Rc::new(vec![1]);
        let mut state = loader.state.borrow_mut();
        state.plan(vec!["old".into()]);
        state.ready.insert(
            "old".into(),
            Entry {
                bytes: bytes.clone(),
                loaded_ms: now_ms(),
            },
        );
        state.ready.insert(
            "root/manifest.json".into(),
            Entry {
                bytes,
                loaded_ms: now_ms(),
            },
        );
        state.plan(vec!["new".into()]);
        assert!(state.ready.contains_key("old"));
        assert!(state.ready.contains_key("root/manifest.json"));
        state.ready.get_mut("root/manifest.json").unwrap().loaded_ms -= METADATA_TTL_MS + 1.0;
        drop(state);
        assert!(loader.cached("root/manifest.json").is_none());
    }

    #[tokio::test]
    async fn background_workers_are_bounded_and_share_inflight_demand() {
        thread_local! {
            static ACTIVE: Cell<usize> = const { Cell::new(0) };
            static PEAK: Cell<usize> = const { Cell::new(0) };
        }
        fn slow(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
            async {
                REQUESTS.with(|n| n.set(n.get() + 1));
                ACTIVE.with(|n| {
                    n.set(n.get() + 1);
                    PEAK.with(|peak| peak.set(peak.get().max(n.get())));
                });
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
                ACTIVE.with(|n| n.set(n.get() - 1));
                Ok(vec![9])
            }
            .boxed_local()
        }
        tokio::task::LocalSet::new()
            .run_until(async {
                REQUESTS.with(|n| n.set(0));
                ACTIVE.with(|n| n.set(0));
                PEAK.with(|n| n.set(0));
                let loader = loader(slow);
                loader.finish_plan(
                    loader.begin_plan(),
                    (0..10).map(|i| format!("tile{i}")).collect(),
                );
                assert_eq!(loader.state.borrow().workers, MAX_BACKGROUND);
                let url = loader.state.borrow().pending.keys().next().unwrap().clone();
                assert_eq!(loader.fetch_bytes(&url).await.unwrap(), [9]);
                tokio::time::timeout(std::time::Duration::from_secs(2), async {
                    while loader.state.borrow().workers != 0 {
                        tokio::task::yield_now().await;
                    }
                })
                .await
                .unwrap();
                assert_eq!(REQUESTS.with(Cell::get), 10);
                assert_eq!(PEAK.with(Cell::get), MAX_BACKGROUND);
                assert_eq!(loader.state.borrow().ready.len(), 10);
                assert!(loader.state.borrow().pending.is_empty());
            })
            .await;
    }

    #[tokio::test]
    async fn failed_background_work_is_suppressed_until_demand_retries() {
        fn fail_once(_: String) -> LocalBoxFuture<'static, Result<Vec<u8>, FetchError>> {
            async {
                REQUESTS.with(|n| {
                    let old = n.replace(n.get() + 1);
                    if old == 0 {
                        Err(FetchError::Http(503))
                    } else {
                        Ok(vec![7])
                    }
                })
            }
            .boxed_local()
        }
        tokio::task::LocalSet::new()
            .run_until(async {
                REQUESTS.with(|n| n.set(0));
                let loader = loader(fail_once);
                loader.finish_plan(loader.begin_plan(), vec!["tile".into()]);
                tokio::task::yield_now().await;
                assert_eq!(loader.state.borrow().workers, 0);
                assert_eq!(REQUESTS.with(Cell::get), 1);
                loader.finish_plan(loader.begin_plan(), vec!["tile".into()]);
                assert_eq!(loader.state.borrow().workers, 0);
                assert_eq!(loader.fetch_bytes("tile").await.unwrap(), [7]);
                assert_eq!(REQUESTS.with(Cell::get), 2);
            })
            .await;
    }

    #[tokio::test]
    async fn replacing_or_clearing_a_plan_drops_stale_results_and_starts_new_work() {
        tokio::task::LocalSet::new()
            .run_until(async {
                let loader = loader(mock);
                loader.finish_plan(loader.begin_plan(), vec!["old".into()]);
                loader.finish_plan(loader.begin_plan(), vec!["new".into()]);
                tokio::time::timeout(std::time::Duration::from_secs(2), async {
                    while loader.state.borrow().workers != 0 {
                        tokio::task::yield_now().await;
                    }
                })
                .await
                .unwrap();
                assert!(loader.cached("old").is_none());
                assert!(loader.cached("new").is_some());
                loader.finish_plan(loader.begin_plan(), vec!["discard".into()]);
                loader.finish_plan(loader.begin_plan(), Vec::new());
                tokio::time::timeout(std::time::Duration::from_secs(2), async {
                    while loader.state.borrow().workers != 0 {
                        tokio::task::yield_now().await;
                    }
                })
                .await
                .unwrap();
                assert!(loader.cached("new").is_some());
                assert!(loader.cached("discard").is_none());
            })
            .await;
    }
}
