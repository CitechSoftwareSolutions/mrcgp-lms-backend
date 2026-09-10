const adminService = require("../src/services/admin.service");

async function test() {
  try {
    console.log("Testing AdminService.getAdminDashboard()...");
    const result = await adminService.getAdminDashboard({ timeRange: "month" });
    console.log("Summary Metrics:", result.summaryMetrics);
    console.log("Revenue Analytics (chart series count):", result.revenueAnalytics.chartSeries.length);
    console.log("Payment Status Breakdown:", result.revenueAnalytics.paymentStatusBreakdown);
    console.log("Trending Courses:", result.trendingCourses);
    console.log("Batch Overview count:", result.batchOverview.length);
    console.log("Upcoming Events count:", result.upcomingEvents.length);
    console.log("Recent Activities count:", result.recentActivities.length);
    console.log("Attention Required count:", result.attentionRequired.length);
    console.log("Student Trend count:", result.studentEnrollmentTrend.length);
    console.log("SUCCESS! All admin dashboard service aggregates computed without error.");
    process.exit(0);
  } catch (err) {
    console.error("Test Admin Service Failed:", err);
    process.exit(1);
  }
}

test();
