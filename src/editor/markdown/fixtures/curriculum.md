
<!-- TODO: confirm the room -->

# Module 2: Debugging Pods
<!-- intent: get engineers reading events before logs -->

**Duration:** 90 min &nbsp; **Prerequisites:** Module 1

## Objectives

By the end, learners can:

1.  *Diagnose* a `CrashLoopBackOff` from events
2.  Explain the difference between a **liveness** and a **readiness** probe
    - with examples
    - under load
3.  Fix a misconfigured `Service`

## Setup

* [ ] Install `kubectl`
* [x] Clone the repo
    * [ ] Check out the `lab_2` branch

> **Note**
> Press <kbd>Ctrl</kbd>+<kbd>C</kbd> to stop.

::: note
Remember to save.
:::

<details>
<summary>Hint</summary>

Look at `kubectl describe pod`.

</details>

```bash
kubectl get pods -n my_ns | grep -v Running
```

~~~~ yaml title="pod.yaml"
apiVersion: v1
```
nested
```
~~~~

Step | Command | Expected
-----|---------|---------
1 | `kubectl apply -f pod.yaml` | created
2 | `kubectl get events` | *Warning*

Instructor notes
----------------

- Allow 10 minutes.

- Walk the room.

  Ask who is stuck.

***

<!--
Facilitator only:

- bring spare laptops
-->

Next: [Module 3](module-3.md#intro).
