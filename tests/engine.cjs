// Exercise the storage and revision engine on historical raw fixtures without
// changing their line numbers or hashes. routing.test.cjs tests the public CLI.
require('../skills/penn-review/scripts/review.cjs').main(process.argv.slice(2))
  .then(data=>process.stdout.write(JSON.stringify(data,null,2)+'\n'))
  .catch(error=>{console.error(error.message);process.exitCode=1;});
