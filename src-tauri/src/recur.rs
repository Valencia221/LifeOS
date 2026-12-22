use chrono::{Datelike, Days, Months, NaiveDate};

/// Siguiente fecha de una serie. `anchor` es el día del mes original, para que
/// "cada 31" vuelva al 31 después de pasar por febrero.
pub fn next_date(date: &str, freq: &str, anchor: Option<u32>) -> Option<String> {
    let d = NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()?;
    let next = match freq {
        "daily" => d.checked_add_days(Days::new(1))?,
        "weekly" => d.checked_add_days(Days::new(7))?,
        "monthly" => {
            let m = d.checked_add_months(Months::new(1))?;
            let want = anchor.unwrap_or_else(|| d.day()).min(31);
            (1..=want).rev().find_map(|day| m.with_day(day))?
        }
        _ => return None,
    };
    Some(next.format("%Y-%m-%d").to_string())
}

pub fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

#[cfg(test)]
mod tests {
    use super::next_date;

    #[test]
    fn monthly_keeps_anchor_day() {
        let feb = next_date("2026-01-31", "monthly", Some(31)).unwrap();
        assert_eq!(feb, "2026-02-28");
        assert_eq!(next_date(&feb, "monthly", Some(31)).unwrap(), "2026-03-31");
        assert_eq!(next_date("2026-12-31", "daily", None).unwrap(), "2027-01-01");
        assert_eq!(next_date("2026-12-31", "never", None), None);
    }
}
