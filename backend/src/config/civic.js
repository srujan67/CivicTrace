module.exports = {
  recurrenceRadiusMeters: Math.max(5, Number(process.env.RECURRENCE_RADIUS_METERS || 50)),
  resolutionMinConfirmations: Math.max(
    1,
    Number(
      process.env.RESOLUTION_MIN_CONFIRMATIONS ||
        (process.env.NODE_ENV === 'production' ? 5 : 2)
    )
  ),
  resolutionMinPercent: Math.min(
    100,
    Math.max(1, Number(process.env.RESOLUTION_MIN_PERCENT || 60))
  ),
};
