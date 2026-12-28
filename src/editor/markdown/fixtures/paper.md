
# Introduction {#sec:intro}

Timing side channels leak secrets through variation in execution time
[@kocher1996; see also @brumley2003, pp. 4--7]. As @bernstein2005 [p. 3] shows,
even *remote* attackers succeed [-@bernstein2005]. The cost is about $5 to $10
per key, not $\mathcal{O}(2^n)$ work.[^cost]

We follow [the standard method][method] and the notation of
<https://example.org/notation>. See @fig:setup and [@eq:mean; @tbl:results].

[^cost]: On-demand prices, as of 2020.

[method]: https://example.org/method "The method"

## Methods {.unnumbered #methods}

![The *setup*, with $n = 10$ probes [@kocher1996]](figures/setup one.png){#fig:setup width=80%}

The mean is

$$
\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i
$$ {#eq:mean}

where $x_i$ is a sample; H~2~O and x^2^ are typeset as usual.
A display $$a^2 + b^2 = c^2$$ may sit inside a paragraph, too.

\begin{equation}
E = mc^2
\end{equation}

Use `clock_gettime`{.c} on Linux, \LaTeX{} for typesetting and
\textsc{small caps} rarely.^[An inline note with *emphasis*.]

``` {.python #lst:mean .numberLines startFrom="10"}
def mean(xs):
    return sum(xs) / len(xs)
```

  Right     Left     Center
-------     ------ ----------
     12     12        12
    123     123       123

Table: Demonstration of simple table syntax.

| Method   | Time (ms) | Notes          |
|:---------|----------:|:--------------:|
| Baseline |      12.3 | see [@kocher1996] |
| Ours     |       4.5 | `a \| b`        |

: Results by method. {#tbl:results}

+---------------+---------------+
| Fruit         | Advantages    |
+===============+===============+
| Bananas       | - wrapper     |
|               | - bright      |
+---------------+---------------+

Latency
:   The time from request to response.

Jitter

:   Variation in latency.

    With a second paragraph.

# Discussion

(@good)  A good example.

As (@good) illustrates, results vary.

| The limerick packs laughs anatomical
|    In space that is quite economical.

::: {.warning #w1 title="Take care"}
Measure *twice*.
:::

Final words, with a long footnote.[^long]

[^long]: The first paragraph of the note.

    A second paragraph, with code:

        x = 1

# References {-}

::: {#refs}
:::
