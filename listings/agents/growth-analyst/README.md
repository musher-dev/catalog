# Growth analyst

Reports each week where new users stop on the way to first use, and suggests one
experiment. It reads analytics and changes nothing.

| What it needs | Why | The least that works |
| --- | --- | --- |
| `POSTHOG_API_KEY` | Reads visits, sign-ups and first use | A PostHog personal API key for one project, with only Insight read and Query read |

**Before you use it:** write down which event means "first use" for your product.
If you use other analytics, replace the credential and its grant in `access`.

**It did its job when** you can open each number in the report and see the same
one.
