package services

import (
	"sort"
	"time"
)

// This catalog follows the official Indonesian public-holiday and joint-leave schedules for 2026-2027.
var indonesianPublicHolidays = map[string]struct{}{
	"2026-01-01": {},
	"2026-01-16": {},
	"2026-02-16": {},
	"2026-02-17": {},
	"2026-03-18": {},
	"2026-03-19": {},
	"2026-03-20": {},
	"2026-03-21": {},
	"2026-03-22": {},
	"2026-03-23": {},
	"2026-03-24": {},
	"2026-04-03": {},
	"2026-04-05": {},
	"2026-05-01": {},
	"2026-05-14": {},
	"2026-05-15": {},
	"2026-05-27": {},
	"2026-05-28": {},
	"2026-05-31": {},
	"2026-06-01": {},
	"2026-06-16": {},
	"2026-08-17": {},
	"2026-08-25": {},
	"2026-12-24": {},
	"2026-12-25": {},
	"2027-01-01": {},
	"2027-01-05": {},
	"2027-02-05": {},
	"2027-02-06": {},
	"2027-03-08": {},
	"2027-03-09": {},
	"2027-03-10": {},
	"2027-03-11": {},
	"2027-03-12": {},
	"2027-03-15": {},
	"2027-03-25": {},
	"2027-03-26": {},
	"2027-03-28": {},
	"2027-05-01": {},
	"2027-05-06": {},
	"2027-05-17": {},
	"2027-05-18": {},
	"2027-05-19": {},
	"2027-05-20": {},
	"2027-06-01": {},
	"2027-06-06": {},
	"2027-08-15": {},
	"2027-08-17": {},
	"2027-12-24": {},
	"2027-12-25": {},
	"2027-12-26": {},
}

func isIndonesianPublicHoliday(day time.Time) bool {
	_, isHoliday := indonesianPublicHolidays[day.Format("2006-01-02")]
	return isHoliday
}

func IndonesianPublicHolidayDates() []string {
	dates := make([]string, 0, len(indonesianPublicHolidays))
	for date := range indonesianPublicHolidays {
		dates = append(dates, date)
	}
	sort.Strings(dates)
	return dates
}
