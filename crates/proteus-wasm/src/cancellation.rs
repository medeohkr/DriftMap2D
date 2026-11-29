//! Cancellation is independent of Proteus so it remains callable during an async &mut borrow.
use futures_util::future::{AbortHandle, AbortRegistration, Abortable, Aborted};
use std::{cell::RefCell, collections::HashMap, future::Future};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Kind {
    Step,
    MarkerForcing,
    MarkerLandmask,
}

#[derive(Default)]
struct State {
    next: u64,
    jobs: HashMap<Kind, (u64, AbortHandle)>,
}

thread_local! { static STATE: RefCell<State> = RefCell::new(State::default()); }

pub(crate) struct Job {
    kind: Kind,
    id: u64,
    registration: Option<AbortRegistration>,
}

impl Job {
    pub(crate) fn new(kind: Kind) -> Self {
        let (abort, registration) = AbortHandle::new_pair();
        let id = STATE.with(|state| {
            let mut state = state.borrow_mut();
            state.next = state.next.wrapping_add(1);
            let id = state.next;
            if let Some((_, previous)) = state.jobs.insert(kind, (id, abort)) {
                previous.abort();
            }
            id
        });
        Self {
            kind,
            id,
            registration: Some(registration),
        }
    }

    pub(crate) async fn run<T>(mut self, operation: impl Future<Output = T>) -> Result<T, Aborted> {
        Abortable::new(operation, self.registration.take().unwrap()).await
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        STATE.with(|state| {
            let mut state = state.borrow_mut();
            if state
                .jobs
                .get(&self.kind)
                .is_some_and(|(id, _)| *id == self.id)
            {
                state.jobs.remove(&self.kind);
            }
        });
    }
}

pub(crate) fn cancel(kind: Kind) {
    STATE.with(|state| {
        if let Some((_, abort)) = state.borrow_mut().jobs.remove(&kind) {
            abort.abort();
        }
    });
}

pub(crate) fn cancel_all() {
    for kind in [Kind::Step, Kind::MarkerForcing, Kind::MarkerLandmask] {
        cancel(kind);
    }
}

pub(crate) fn error() -> wasm_bindgen::JsValue {
    let error = js_sys::Error::new("Tile loading cancelled");
    error.set_name("AbortError");
    error.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn marker_cancellation_leaves_the_simulation_operation_alone() {
        cancel_all();
        let step = Job::new(Kind::Step);
        let forcing = Job::new(Kind::MarkerForcing);
        let landmask = Job::new(Kind::MarkerLandmask);
        cancel(Kind::MarkerForcing);
        cancel(Kind::MarkerLandmask);
        assert!(forcing.run(async {}).await.is_err());
        assert!(landmask.run(async {}).await.is_err());
        assert_eq!(step.run(async { 42 }).await.unwrap(), 42);
    }

    #[tokio::test]
    async fn superseded_jobs_cannot_unregister_their_replacements() {
        cancel_all();
        let stale = Job::new(Kind::MarkerForcing);
        let current = Job::new(Kind::MarkerForcing);
        assert!(stale.run(async {}).await.is_err());
        cancel_all();
        assert!(current.run(async {}).await.is_err());
    }

    #[tokio::test]
    async fn reset_drops_the_pending_operation_so_its_engine_borrow_can_end() {
        use std::{cell::Cell, rc::Rc, task::Poll};
        struct OnDrop(Rc<Cell<bool>>);
        impl Drop for OnDrop {
            fn drop(&mut self) {
                self.0.set(true);
            }
        }
        cancel_all();
        let dropped = Rc::new(Cell::new(false));
        let drop_flag = dropped.clone();
        let mut operation = Box::pin(Job::new(Kind::Step).run(async move {
            let _drop = OnDrop(drop_flag);
            std::future::pending::<()>().await;
        }));
        std::future::poll_fn(|cx| {
            assert!(operation.as_mut().poll(cx).is_pending());
            Poll::Ready(())
        })
        .await;
        cancel_all();
        assert!(operation.await.is_err());
        assert!(dropped.get());
    }
}
